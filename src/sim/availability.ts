import { getModelSizeConfig } from '@/data/clients';
import { getComponentById } from '@/data/components';
import { getFacilityDefById, getPlaceableById } from '@/data/facilities';
import { getResearchNodeById } from '@/data/research';
import { getRackUsedUnits, getServerRackUnits } from './cluster';
import {
  evaluateServerBuild,
  evaluateServerSoftWarnings,
  getSpecPartList,
} from './compatibility';
import { getActiveEventModifiers } from './events';
import { findFreeFloorTile } from './grid';
import { roundTo } from './notifications';
import {
  getResearchModifiers,
  hasResearch,
  isComponentUnlockedByResearch,
  isObjectUnlockedByResearch,
} from './research';
import { getDataScientistDatasetDiscount } from './staff';
import type {
  AIModelSize,
  DatasetDefinition,
  FacilityId,
  GameState,
  HardwareComponent,
  PlaceableObjectType,
  ServerBuildSpec,
} from './types';

export type AvailabilityReason =
  | { code: 'research_locked'; researchId: string; researchNameKey: string }
  | {
      code:
        | 'incompatible_form_factor'
        | 'incompatible_socket'
        | 'incompatible_memory'
        | 'gpu_slots_full'
        | 'ram_slots_full'
        | 'requires_liquid_cooling';
      detail?: string;
    }
  | { code: 'out_of_stock'; needed: number; owned: number }
  | { code: 'insufficient_funds'; shortfallEur: number; effectiveCostEur: number }
  | { code: 'power_warning' | 'cooling_warning'; requiredW: number; capacityW: number };

export interface ComponentAvailabilityResult {
  status: 'available' | 'warning' | 'disabled';
  effectivePriceEur: number;
  ownedQty: number;
  reasons: AvailabilityReason[];
}

export interface EvaluateComponentAvailabilityContext {
  spec?: ServerBuildSpec;
  quantity?: number;
  buyMissingParts?: boolean;
  shopOnly?: boolean;
}

export interface EvaluateBuildReadinessOptions {
  targetRackId: string | null;
  targetFacilityId: FacilityId;
  quantity: number;
  buyMissingParts: boolean;
  editServerId?: string | null;
}

export interface BuildReadinessResult {
  ok: boolean;
  blockingReasonCode?: string;
  blockingParams?: Record<string, string | number>;
  totalMissingCostEur: number;
  partsFromInventory: Record<string, number>;
  missingParts: Record<string, number>;
  maxFitInTarget: number;
  warnings: string[];
}

export interface CloneRackQuote {
  ok: boolean;
  blockingReasonCode?: string;
  blockingDetails: string[];
  rackObjectType: PlaceableObjectType;
  frameCostEur: number;
  serverCount: number;
  partsFromInventory: number;
  missingPartsCostEur: number;
  totalCostEur: number;
  totalPowerWatts: number;
  hasInferenceServers: boolean;
}

function researchNameKey(researchId: string): string {
  return getResearchNodeById(researchId)?.nameKey ?? `research.${researchId}.name`;
}

function isPartResearchLocked(state: GameState, part: HardwareComponent): boolean {
  if (part.requiresResearchId && !hasResearch(state, part.requiresResearchId)) {
    return true;
  }
  return !isComponentUnlockedByResearch(state, part.id);
}

function readInferenceVramMult(state: GameState): number {
  const mods = getResearchModifiers(state) as ReturnType<typeof getResearchModifiers> & {
    inferenceVramMult?: number;
  };
  return typeof mods.inferenceVramMult === 'number' && Number.isFinite(mods.inferenceVramMult)
    ? mods.inferenceVramMult
    : 1;
}

export function getEffectiveComponentPrice(state: GameState, part: HardwareComponent): number {
  const eventMods = getActiveEventModifiers(state);
  const researchMods = getResearchModifiers(state);
  const slotMult = eventMods.componentPriceMultipliers[part.slot] ?? 1;
  const gpuMult = part.slot === 'gpu' ? Math.max(slotMult, eventMods.gpuPriceMult) : slotMult;
  return roundTo(part.priceEur * gpuMult * (1 - researchMods.bulkComponentDiscount), 2);
}

export function getEffectiveDatasetPrice(state: GameState, dataset: DatasetDefinition): number {
  const discount = getDataScientistDatasetDiscount(state);
  return roundTo(dataset.priceEur * (1 - discount), 2);
}

export function getModelInferenceVramGb(state: GameState, size: AIModelSize): number {
  const cfg = getModelSizeConfig(size);
  return Math.max(2, Math.round(cfg.inferenceVramGb * readInferenceVramMult(state)));
}

export function getMaxServersFittingInRack(
  state: GameState,
  rackId: string,
  chassis: HardwareComponent | undefined,
  excludeServerId?: string,
): number {
  const rack = state.racks.find((r) => r.id === rackId);
  if (!rack || !chassis || chassis.slot !== 'chassis') return 0;

  const serverU =
    chassis.rackUnits && chassis.rackUnits > 0 ? chassis.rackUnits : 2;
  if (serverU <= 0) return 0;

  let used = getRackUsedUnits(state, rackId);
  if (excludeServerId) {
    const excluded = state.servers.find((s) => s.id === excludeServerId);
    if (excluded && excluded.rackId === rackId) {
      used -= excluded.stats.rackUnits > 0 ? excluded.stats.rackUnits : 2;
    }
  }
  const freeU = Math.max(0, rack.capacityU - used);
  return Math.floor(freeU / serverU);
}

function collectSpecCompatibilityReasons(
  spec: ServerBuildSpec,
  part: HardwareComponent,
): AvailabilityReason[] {
  const reasons: AvailabilityReason[] = [];
  const chassis = getComponentById(spec.chassisId);
  const motherboard = getComponentById(spec.motherboardId);
  const cooling = getComponentById(spec.coolingId);

  if (part.slot === 'motherboard' && chassis && part.formFactor) {
    if (!(chassis.supportedFormFactors ?? []).includes(part.formFactor)) {
      reasons.push({
        code: 'incompatible_form_factor',
        detail: part.formFactor,
      });
    }
  }

  if (part.slot === 'chassis' && motherboard?.formFactor) {
    if (!(part.supportedFormFactors ?? []).includes(motherboard.formFactor)) {
      reasons.push({
        code: 'incompatible_form_factor',
        detail: motherboard.formFactor,
      });
    }
  }

  if (part.slot === 'cpu' && motherboard?.socket && part.socket !== motherboard.socket) {
    reasons.push({ code: 'incompatible_socket', detail: motherboard.socket });
  }

  if (part.slot === 'motherboard' && spec.cpuId) {
    const cpu = getComponentById(spec.cpuId);
    if (cpu?.socket && part.socket && cpu.socket !== part.socket) {
      reasons.push({ code: 'incompatible_socket', detail: part.socket });
    }
  }

  if (part.slot === 'ram' && motherboard?.memoryType && part.memoryType !== motherboard.memoryType) {
    reasons.push({ code: 'incompatible_memory', detail: motherboard.memoryType });
  }

  if (part.slot === 'motherboard' && spec.ramId) {
    const ram = getComponentById(spec.ramId);
    if (ram?.memoryType && part.memoryType && ram.memoryType !== part.memoryType) {
      reasons.push({ code: 'incompatible_memory', detail: part.memoryType });
    }
  }

  if (part.slot === 'gpu') {
    const gpuCount = Math.max(1, Math.floor(spec.gpuCount || 1));
    const limits: number[] = [];
    if (motherboard?.pcieGpuSlots !== undefined) limits.push(motherboard.pcieGpuSlots);
    if (chassis?.maxGpus !== undefined) limits.push(chassis.maxGpus);
    if (limits.length > 0 && gpuCount > Math.min(...limits)) {
      reasons.push({ code: 'gpu_slots_full', detail: String(Math.min(...limits)) });
    }
    if (part.requiresLiquidCooling) {
      const kind = cooling?.coolingKind ?? 'air';
      if (kind !== 'liquid' && kind !== 'immersion') {
        reasons.push({ code: 'requires_liquid_cooling' });
      }
    }
  }

  if (part.slot === 'ram') {
    const ramCount = Math.max(1, Math.floor(spec.ramCount || 1));
    if (motherboard?.ramSlots !== undefined && ramCount > motherboard.ramSlots) {
      reasons.push({ code: 'ram_slots_full', detail: String(motherboard.ramSlots) });
    }
  }

  if (part.slot === 'cooling') {
    if (
      chassis?.formFactor &&
      part.supportedFormFactors &&
      !part.supportedFormFactors.includes(chassis.formFactor)
    ) {
      reasons.push({ code: 'incompatible_form_factor', detail: chassis.formFactor });
    }
    const gpu = getComponentById(spec.gpuId);
    const needsLiquid =
      chassis?.requiresLiquidCooling === true || gpu?.requiresLiquidCooling === true;
    const kind = part.coolingKind ?? 'air';
    if (needsLiquid && kind !== 'liquid' && kind !== 'immersion') {
      reasons.push({ code: 'requires_liquid_cooling' });
    }
  }

  if (part.slot === 'chassis' && part.requiresLiquidCooling) {
    const kind = cooling?.coolingKind ?? 'air';
    if (cooling && kind !== 'liquid' && kind !== 'immersion') {
      reasons.push({ code: 'requires_liquid_cooling' });
    }
  }

  return reasons;
}

export function evaluateComponentAvailability(
  state: GameState,
  part: HardwareComponent,
  ctx: EvaluateComponentAvailabilityContext = {},
): ComponentAvailabilityResult {
  const reasons: AvailabilityReason[] = [];
  const quantity = Math.max(1, Math.floor(ctx.quantity ?? 1));
  const ownedQty = Math.max(0, Math.floor(state.inventory[part.id] ?? 0));
  const effectivePriceEur = getEffectiveComponentPrice(state, part);
  const buyMissingParts = ctx.buyMissingParts ?? true;

  if (isPartResearchLocked(state, part)) {
    const researchId = part.requiresResearchId ?? '';
    reasons.push({
      code: 'research_locked',
      researchId,
      researchNameKey: researchId ? researchNameKey(researchId) : 'common.locked',
    });
  }

  if (!ctx.shopOnly && ctx.spec) {
    reasons.push(...collectSpecCompatibilityReasons(ctx.spec, part));
  }

  if (!ctx.shopOnly && !buyMissingParts && ownedQty < quantity) {
    reasons.push({ code: 'out_of_stock', needed: quantity, owned: ownedQty });
  }

  const unitsToBuy = ctx.shopOnly
    ? quantity
    : buyMissingParts
      ? Math.max(0, quantity - ownedQty)
      : 0;
  const effectiveCostEur = roundTo(effectivePriceEur * unitsToBuy, 2);
  if (effectiveCostEur > 0 && state.economy.balanceEur < effectiveCostEur) {
    reasons.push({
      code: 'insufficient_funds',
      shortfallEur: roundTo(effectiveCostEur - state.economy.balanceEur, 2),
      effectiveCostEur,
    });
  }

  if (!ctx.shopOnly && ctx.spec && (part.slot === 'psu' || part.slot === 'cooling')) {
    const preview = evaluateServerBuild({
      ...ctx.spec,
      ...(part.slot === 'psu' ? { psuId: part.id } : { coolingId: part.id }),
    });
    if (part.slot === 'psu') {
      const capacityW = (part.psuCapacityWatts ?? 0) * Math.max(1, ctx.spec.psuCount || 1);
      if (capacityW > 0 && capacityW < preview.stats.loadWatts) {
        reasons.push({
          code: 'power_warning',
          requiredW: Math.round(preview.stats.loadWatts),
          capacityW,
        });
      }
    }
    if (part.slot === 'cooling') {
      const capacityW = part.coolingCapacityWatts ?? 0;
      if (capacityW > 0 && capacityW < preview.stats.loadWatts) {
        reasons.push({
          code: 'cooling_warning',
          requiredW: Math.round(preview.stats.loadWatts),
          capacityW,
        });
      }
    }
  }

  const disabling = reasons.some(
    (r) =>
      r.code === 'research_locked' ||
      r.code === 'incompatible_form_factor' ||
      r.code === 'incompatible_socket' ||
      r.code === 'incompatible_memory' ||
      r.code === 'gpu_slots_full' ||
      r.code === 'ram_slots_full' ||
      r.code === 'requires_liquid_cooling' ||
      r.code === 'out_of_stock' ||
      r.code === 'insufficient_funds',
  );
  const warning = reasons.some((r) => r.code === 'power_warning' || r.code === 'cooling_warning');

  return {
    status: disabling ? 'disabled' : warning ? 'warning' : 'available',
    effectivePriceEur,
    ownedQty,
    reasons,
  };
}

function tallyPartsForQuantity(
  spec: ServerBuildSpec,
  quantity: number,
): Record<string, number> {
  const needed: Record<string, number> = {};
  for (const entry of getSpecPartList(spec)) {
    needed[entry.componentId] = (needed[entry.componentId] ?? 0) + entry.quantity * quantity;
  }
  return needed;
}

function splitInventory(
  needed: Record<string, number>,
  inventory: Record<string, number>,
): { partsFromInventory: Record<string, number>; missingParts: Record<string, number> } {
  const partsFromInventory: Record<string, number> = {};
  const missingParts: Record<string, number> = {};
  for (const [id, qty] of Object.entries(needed)) {
    const owned = Math.max(0, Math.floor(inventory[id] ?? 0));
    const fromInv = Math.min(owned, qty);
    const missing = qty - fromInv;
    if (fromInv > 0) partsFromInventory[id] = fromInv;
    if (missing > 0) missingParts[id] = missing;
  }
  return { partsFromInventory, missingParts };
}

function costOfMissingParts(state: GameState, missingParts: Record<string, number>): number {
  let total = 0;
  for (const [id, qty] of Object.entries(missingParts)) {
    const part = getComponentById(id);
    if (!part) continue;
    total += getEffectiveComponentPrice(state, part) * qty;
  }
  return roundTo(total, 2);
}

export function evaluateBuildReadiness(
  state: GameState,
  spec: ServerBuildSpec,
  opts: EvaluateBuildReadinessOptions,
): BuildReadinessResult {
  const quantity = Math.max(1, Math.floor(opts.quantity || 1));
  const warnings: string[] = [];
  const empty: BuildReadinessResult = {
    ok: false,
    totalMissingCostEur: 0,
    partsFromInventory: {},
    missingParts: {},
    maxFitInTarget: 0,
    warnings,
  };

  const facility = state.facilities[opts.targetFacilityId];
  if (!facility || !facility.unlocked) {
    return { ...empty, blockingReasonCode: 'error.facilityLocked' };
  }

  const compat = evaluateServerBuild(spec);
  if (!compat.valid) {
    return {
      ...empty,
      blockingReasonCode: 'error.invalidBuild',
    };
  }

  for (const soft of evaluateServerSoftWarnings(spec, compat.stats)) {
    warnings.push(soft.code);
  }

  for (const entry of getSpecPartList(spec)) {
    const part = getComponentById(entry.componentId);
    if (!part) {
      return { ...empty, blockingReasonCode: 'error.invalidComponent' };
    }
    if (isPartResearchLocked(state, part)) {
      return {
        ...empty,
        blockingReasonCode: 'error.researchLocked',
        blockingParams: { nodeId: part.requiresResearchId ?? part.id },
      };
    }
  }

  const chassis = getComponentById(spec.chassisId);
  let maxFitInTarget = quantity;
  if (opts.targetRackId) {
    const rack = state.racks.find((r) => r.id === opts.targetRackId);
    if (!rack || rack.facilityId !== opts.targetFacilityId) {
      return { ...empty, blockingReasonCode: 'error.invalidRack' };
    }
    maxFitInTarget = getMaxServersFittingInRack(
      state,
      opts.targetRackId,
      chassis,
      opts.editServerId ?? undefined,
    );
    if (maxFitInTarget < quantity) {
      return {
        ...empty,
        maxFitInTarget,
        blockingReasonCode: 'error.noSpaceInRack',
        blockingParams: { needed: quantity, fits: maxFitInTarget },
      };
    }
  } else {
    const serverU = getServerRackUnits(spec);
    let floorFits = 0;
    for (const rack of state.racks) {
      if (rack.facilityId !== opts.targetFacilityId || rack.objectType !== 'floor_stand') continue;
      floorFits += getMaxServersFittingInRack(
        state,
        rack.id,
        chassis,
        opts.editServerId ?? undefined,
      );
    }
    const freeTile = findFreeFloorTile(state, opts.targetFacilityId, 1, 1);
    if (freeTile) {
      const standCapacityU = getPlaceableById('floor_stand')?.capacityU ?? 4;
      floorFits += Math.floor(standCapacityU / Math.max(1, serverU));
    }
    maxFitInTarget = floorFits;
    if (maxFitInTarget < quantity) {
      return {
        ...empty,
        maxFitInTarget,
        blockingReasonCode: 'error.noFreeFloorTile',
        blockingParams: { needed: quantity, fits: maxFitInTarget },
      };
    }
  }

  const needed = tallyPartsForQuantity(spec, quantity);
  if (opts.editServerId) {
    const editing = state.servers.find((s) => s.id === opts.editServerId);
    if (editing) {
      for (const entry of getSpecPartList(editing.spec)) {
        needed[entry.componentId] = Math.max(
          0,
          (needed[entry.componentId] ?? 0) - entry.quantity,
        );
      }
    }
  }

  const { partsFromInventory, missingParts } = splitInventory(needed, state.inventory);
  const totalMissingCostEur = costOfMissingParts(state, missingParts);

  if (!opts.buyMissingParts && Object.keys(missingParts).length > 0) {
    return {
      ok: false,
      blockingReasonCode: 'error.insufficientInventory',
      totalMissingCostEur,
      partsFromInventory,
      missingParts,
      maxFitInTarget,
      warnings,
    };
  }

  if (opts.buyMissingParts && state.economy.balanceEur < totalMissingCostEur) {
    return {
      ok: false,
      blockingReasonCode: 'error.insufficientFunds',
      blockingParams: {
        required: totalMissingCostEur,
        current: roundTo(state.economy.balanceEur, 2),
      },
      totalMissingCostEur,
      partsFromInventory,
      missingParts,
      maxFitInTarget,
      warnings,
    };
  }

  return {
    ok: true,
    totalMissingCostEur: opts.buyMissingParts ? totalMissingCostEur : 0,
    partsFromInventory,
    missingParts,
    maxFitInTarget,
    warnings,
  };
}

export function computeCloneRackQuote(
  state: GameState,
  sourceRackId: string,
  targetFacilityId: FacilityId,
  buyMissingParts: boolean,
): CloneRackQuote {
  const fallback: CloneRackQuote = {
    ok: false,
    blockingDetails: [],
    rackObjectType: 'rack_12u',
    frameCostEur: 0,
    serverCount: 0,
    partsFromInventory: 0,
    missingPartsCostEur: 0,
    totalCostEur: 0,
    totalPowerWatts: 0,
    hasInferenceServers: false,
  };

  const sourceRack = state.racks.find((r) => r.id === sourceRackId);
  if (!sourceRack) {
    return { ...fallback, blockingReasonCode: 'error.invalidRack', blockingDetails: ['missing_rack'] };
  }

  const rackObjectType = sourceRack.objectType as PlaceableObjectType;
  const placeable = getPlaceableById(rackObjectType);
  const frameCostEur = placeable?.priceEur ?? 0;
  const servers = state.servers.filter((s) => s.rackId === sourceRackId);
  const hasInferenceServers = servers.some(
    (s) => s.workload === 'inference' || (s.inferenceAssignments?.length ?? 0) > 0,
  );

  const blockingDetails: string[] = [];
  const targetFacility = state.facilities[targetFacilityId];
  if (!targetFacility || !targetFacility.unlocked) {
    blockingDetails.push('facility_locked');
  }

  try {
    getFacilityDefById(targetFacilityId);
  } catch {
    blockingDetails.push('unknown_facility');
  }

  if (placeable && !placeable.allowedFacilityIds.includes(targetFacilityId)) {
    blockingDetails.push('rack_not_allowed');
  }

  if (placeable?.requiresResearchId && !hasResearch(state, placeable.requiresResearchId)) {
    blockingDetails.push('rack_research_locked');
  }
  if (!isObjectUnlockedByResearch(state, rackObjectType)) {
    blockingDetails.push('rack_research_locked');
  }

  const needed: Record<string, number> = {};
  let totalPowerWatts = 0;
  for (const server of servers) {
    totalPowerWatts += server.stats.loadWatts;
    for (const entry of getSpecPartList(server.spec)) {
      needed[entry.componentId] = (needed[entry.componentId] ?? 0) + entry.quantity;
      const part = getComponentById(entry.componentId);
      if (part && isPartResearchLocked(state, part)) {
        blockingDetails.push(`research_locked:${part.id}`);
      }
    }
  }

  const { partsFromInventory, missingParts } = splitInventory(needed, state.inventory);
  const partsFromInventoryCount = Object.values(partsFromInventory).reduce((s, n) => s + n, 0);
  const missingPartsCostEur = costOfMissingParts(state, missingParts);
  const chargedMissing = buyMissingParts ? missingPartsCostEur : 0;
  const totalCostEur = roundTo(frameCostEur + chargedMissing, 2);

  if (!buyMissingParts && Object.keys(missingParts).length > 0) {
    blockingDetails.push('insufficient_inventory');
  }
  if (state.economy.balanceEur < totalCostEur) {
    blockingDetails.push('insufficient_funds');
  }

  const uniqueDetails = [...new Set(blockingDetails)];
  const blockingReasonCode =
    uniqueDetails.includes('facility_locked')
      ? 'error.facilityLocked'
      : uniqueDetails.includes('rack_not_allowed')
        ? 'error.objectNotAllowed'
        : uniqueDetails.includes('rack_research_locked') ||
            uniqueDetails.some((d) => d.startsWith('research_locked:'))
          ? 'error.researchLocked'
          : uniqueDetails.includes('insufficient_inventory')
            ? 'error.insufficientInventory'
            : uniqueDetails.includes('insufficient_funds')
              ? 'error.insufficientFunds'
              : uniqueDetails.length > 0
                ? 'error.invalidRack'
                : undefined;

  return {
    ok: uniqueDetails.length === 0,
    blockingReasonCode,
    blockingDetails: uniqueDetails,
    rackObjectType,
    frameCostEur,
    serverCount: servers.length,
    partsFromInventory: partsFromInventoryCount,
    missingPartsCostEur,
    totalCostEur,
    totalPowerWatts: roundTo(totalPowerWatts, 1),
    hasInferenceServers,
  };
}
