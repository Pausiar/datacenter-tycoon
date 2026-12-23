import { getApiPricingTier, getComponentById, getDatasetById, getModelSizeConfig } from '@/data';
import { formatCurrencyEUR, t } from '@/i18n';
import {
  evaluateComponentAvailability,
  getEffectiveComponentPrice,
  getMaxServersFittingInRack,
  type AvailabilityReason,
  type ComponentAvailabilityResult,
  type EvaluateComponentAvailabilityContext,
} from '@/sim/availability';
import {
  evaluateServerSoftWarnings,
  type ServerSoftWarning,
} from '@/sim/compatibility';
import { SIM_CONSTANTS } from '@/sim/contracts';
import type {
  AIModelProject,
  AIModelSize,
  AISpecialty,
  AITrainingPhase,
  ClusterGroup,
  CompatibilityIssue,
  CompatibilityResult,
  FacilityId,
  GameLocale,
  GameState,
  HardwareComponent,
  PlaceableObjectType,
  QualityBreakdown,
  ServerBuildSpec,
  ServerComputedStats,
  ServerInstance,
} from '@/sim/types';

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function getServerGpuCount(spec: ServerBuildSpec): number {
  return spec.gpuId ? Math.max(0, spec.gpuCount) : 0;
}

export function getServerRackUnitsPreview(spec: ServerBuildSpec): number {
  const chassis = getComponentById(spec.chassisId);
  if (!chassis || chassis.slot !== 'chassis') return 0;
  return chassis.rackUnits && chassis.rackUnits > 0 ? chassis.rackUnits : 2;
}

export function getRackUsedUnitsPreview(state: GameState, rackId: string): number {
  return state.servers
    .filter((s) => s.rackId === rackId)
    .reduce((sum, s) => sum + (s.stats.rackUnits > 0 ? s.stats.rackUnits : 2), 0);
}

export function getServerResaleValueEur(
  buildCostEur: number,
  resaleFactor: number,
): number {
  return Math.round(buildCostEur * resaleFactor);
}

export function isFloorStandRack(rack: { objectType?: string } | undefined): boolean {
  return rack?.objectType === 'floor_stand';
}

/**
 * Pure UI-side fallback matching the 9-slot compatibility rules in the MVP spec.
 * Used only when a CompatibilityEngine instance is not injected via props.
 */
export function evaluateServerBuildPreview(spec: ServerBuildSpec): CompatibilityResult {
  const issues: CompatibilityIssue[] = [];
  const chassis = getComponentById(spec.chassisId);
  const mb = getComponentById(spec.motherboardId);
  const cpu = getComponentById(spec.cpuId);
  const ram = getComponentById(spec.ramId);
  const gpu = getComponentById(spec.gpuId);
  const storage = getComponentById(spec.storageId);
  const psu = getComponentById(spec.psuId);
  const cooling = getComponentById(spec.coolingId);
  const network = getComponentById(spec.networkId);

  if (!chassis || chassis.slot !== 'chassis') {
    issues.push({ code: 'compat.chassisRequired', severity: 'error', slot: 'chassis' });
  }

  if (!mb || mb.slot !== 'motherboard') {
    issues.push({ code: 'compat.motherboardRequired', severity: 'error', slot: 'motherboard' });
  } else if (
    chassis?.supportedFormFactors &&
    mb.formFactor &&
    !chassis.supportedFormFactors.includes(mb.formFactor)
  ) {
    issues.push({
      code: 'compat.formFactorMismatch',
      severity: 'error',
      slot: 'motherboard',
      params: { mb: mb.formFactor, chassis: chassis.formFactor ?? '' },
    });
  }

  const cpuCount = Math.max(0, spec.cpuCount);
  if (!cpu || cpu.slot !== 'cpu' || cpuCount < 1) {
    issues.push({ code: 'compat.cpuRequired', severity: 'error', slot: 'cpu' });
  } else if (mb) {
    if (cpuCount > (mb.cpuSockets ?? 1)) {
      issues.push({
        code: 'compat.cpuCountExceeded',
        severity: 'error',
        slot: 'cpu',
        params: { max: mb.cpuSockets ?? 1 },
      });
    }
    if (mb.socket && cpu.socket !== mb.socket) {
      issues.push({
        code: 'compat.socketMismatch',
        severity: 'error',
        slot: 'cpu',
        params: { expected: mb.socket },
      });
    }
  }

  const ramCount = Math.max(0, spec.ramCount);
  if (!ram || ram.slot !== 'ram' || ramCount < 1) {
    issues.push({ code: 'compat.ramRequired', severity: 'error', slot: 'ram' });
  } else if (mb) {
    if (ramCount > (mb.ramSlots ?? 1)) {
      issues.push({
        code: 'compat.ramCountExceeded',
        severity: 'error',
        slot: 'ram',
        params: { max: mb.ramSlots ?? 1 },
      });
    }
    if (mb.memoryType && ram.memoryType !== mb.memoryType) {
      issues.push({
        code: 'compat.memoryTypeMismatch',
        severity: 'error',
        slot: 'ram',
        params: { expected: mb.memoryType },
      });
    }
  }

  const gpuCount = gpu ? Math.max(0, spec.gpuCount) : 0;
  const maxGpus = Math.min(mb?.pcieGpuSlots ?? Infinity, chassis?.maxGpus ?? Infinity);
  if (!gpu || gpuCount === 0) {
    issues.push({ code: 'compat.gpuMissingWarning', severity: 'warning', slot: 'gpu' });
  } else if (Number.isFinite(maxGpus) && gpuCount > maxGpus) {
    issues.push({
      code: 'compat.gpuCountExceeded',
      severity: 'error',
      slot: 'gpu',
      params: { max: maxGpus },
    });
  }

  const storageCount = Math.max(0, spec.storageCount);
  const maxStorage = Math.min(mb?.storagePorts ?? Infinity, chassis?.storageBays ?? Infinity);
  if (!storage || storage.slot !== 'storage' || storageCount < 1) {
    issues.push({ code: 'compat.storageRequired', severity: 'error', slot: 'storage' });
  } else if (Number.isFinite(maxStorage) && storageCount > maxStorage) {
    issues.push({
      code: 'compat.storageCountExceeded',
      severity: 'error',
      slot: 'storage',
      params: { max: maxStorage },
    });
  }

  const idleWatts =
    (chassis?.idleWatts ?? 0) +
    (mb?.idleWatts ?? 0) +
    (cpu?.idleWatts ?? 0) * cpuCount +
    (ram?.idleWatts ?? 0) * ramCount +
    (gpu?.idleWatts ?? 0) * gpuCount +
    (storage?.idleWatts ?? 0) * storageCount +
    (cooling?.idleWatts ?? 0) +
    (network?.idleWatts ?? 0);

  const loadWatts =
    (chassis?.loadWatts ?? 0) +
    (mb?.loadWatts ?? 0) +
    (cpu?.loadWatts ?? 0) * cpuCount +
    (ram?.loadWatts ?? 0) * ramCount +
    (gpu?.loadWatts ?? 0) * gpuCount +
    (storage?.loadWatts ?? 0) * storageCount +
    (cooling?.loadWatts ?? 0) +
    (network?.loadWatts ?? 0);

  const psuCount = Math.max(0, spec.psuCount);
  const totalPsuWatts = (psu?.psuCapacityWatts ?? 0) * psuCount;
  if (!psu || psu.slot !== 'psu' || psuCount < 1) {
    issues.push({ code: 'compat.psuRequired', severity: 'error', slot: 'psu' });
  } else {
    if (chassis?.psuBays && psuCount > chassis.psuBays) {
      issues.push({
        code: 'compat.psuCountExceeded',
        severity: 'error',
        slot: 'psu',
        params: { max: chassis.psuBays },
      });
    }
    if (totalPsuWatts < loadWatts) {
      issues.push({
        code: 'compat.psuInsufficient',
        severity: 'error',
        slot: 'psu',
        params: { psu: totalPsuWatts, load: loadWatts },
      });
    } else if (loadWatts > 0 && totalPsuWatts < loadWatts * SIM_CONSTANTS.PSU_TIGHT_MARGIN_RATIO) {
      issues.push({
        code: 'compat.psuTightMargin',
        severity: 'warning',
        slot: 'psu',
        params: { psu: totalPsuWatts, load: loadWatts },
      });
    }
  }

  let estimatedLoadTempC = SIM_CONSTANTS.COOLING_NOMINAL_AMBIENT_C;
  let coolingHeadroomWatts = 0;
  if (!cooling || cooling.slot !== 'cooling') {
    issues.push({ code: 'compat.coolingRequired', severity: 'error', slot: 'cooling' });
  } else {
    if (
      chassis?.formFactor &&
      cooling.supportedFormFactors &&
      !cooling.supportedFormFactors.includes(chassis.formFactor)
    ) {
      issues.push({ code: 'compat.coolingIncompatible', severity: 'error', slot: 'cooling' });
    }
    const coolingCap = cooling.coolingCapacityWatts ?? 1;
    coolingHeadroomWatts = coolingCap - loadWatts;
    estimatedLoadTempC =
      SIM_CONSTANTS.COOLING_NOMINAL_AMBIENT_C +
      (loadWatts / coolingCap) * SIM_CONSTANTS.COOLING_HEAT_DELTA_MULTIPLIER;
    if (estimatedLoadTempC > SIM_CONSTANTS.COOLING_MAX_TEMP_C) {
      issues.push({
        code: 'compat.coolingInsufficient',
        severity: 'error',
        slot: 'cooling',
        params: { temp: estimatedLoadTempC.toFixed(1) },
      });
    } else if (estimatedLoadTempC > SIM_CONSTANTS.COOLING_WARN_TEMP_C) {
      issues.push({
        code: 'compat.coolingHighTemp',
        severity: 'warning',
        slot: 'cooling',
        params: { temp: estimatedLoadTempC.toFixed(1) },
      });
    }
  }

  const buildCostEur =
    (chassis?.priceEur ?? 0) +
    (mb?.priceEur ?? 0) +
    (cpu?.priceEur ?? 0) * cpuCount +
    (ram?.priceEur ?? 0) * ramCount +
    (gpu?.priceEur ?? 0) * gpuCount +
    (storage?.priceEur ?? 0) * storageCount +
    (psu?.priceEur ?? 0) * psuCount +
    (cooling?.priceEur ?? 0) +
    (network?.priceEur ?? 0);

  const stats: ServerComputedStats = {
    computeTflops: (gpu?.tflopsFp16 ?? 0) * gpuCount + (cpu?.tflopsFp16 ?? 0) * cpuCount,
    vramGb: (gpu?.vramGb ?? 0) * gpuCount,
    ramGb: (ram?.ramGb ?? 0) * ramCount,
    storageTb: (storage?.storageTb ?? 0) * storageCount,
    storageReadGbps: storage ? (storage.readSpeedGbps ?? 0) : 0,
    networkGbps: network?.bandwidthGbps ?? mb?.integratedNicGbps ?? 1,
    idleWatts,
    loadWatts,
    estimatedLoadTempC,
    coolingHeadroomWatts,
    psuHeadroomRatio: loadWatts > 0 ? totalPsuWatts / loadWatts : 0,
    buildCostEur,
    rackUnits: chassis?.rackUnits ?? 0,
  };

  return {
    valid: issues.every((i) => i.severity !== 'error'),
    issues,
    stats,
  };
}

export function getPhaseForProgressPreview(progressPct: number): AITrainingPhase {
  if (progressPct < 50) return 'pretraining';
  if (progressPct < 70) return 'finetuning';
  if (progressPct < 80) return 'evaluation';
  if (progressPct < 90) return 'optimization';
  return 'publication';
}

export function estimateModelQualityPreview(
  size: AIModelSize,
  specialty: AISpecialty,
  datasetId: string,
): QualityBreakdown {
  const cfg = getModelSizeConfig(size);
  const dataset = getDatasetById(datasetId);
  const sizeTb = dataset?.sizeTb ?? 0.4;
  const dsQuality = dataset?.quality ?? 45;
  const bonus =
    dataset && (dataset.specialtyBonus === specialty || dataset.specialtyBonus === 'general')
      ? dataset.specialtyBonusPoints
      : 0;

  const overall = clamp(
    Math.round(cfg.archBaseQuality + 14 * Math.log2(1 + sizeTb) * (dsQuality / 100) + bonus),
    25,
    96,
  );

  const reasoningBias = specialty === 'reasoning' ? 6 : specialty === 'coding' ? 2 : -1;
  const codingBias = specialty === 'coding' ? 7 : specialty === 'reasoning' ? 2 : -2;
  const knowledgeBias = specialty === 'conversational' ? 5 : 1;
  const efficiencyBias = size === '1B' ? 12 : size === '3B' ? 6 : size === '7B' ? 0 : -5;

  return {
    overall,
    reasoning: clamp(overall + reasoningBias, 20, 99),
    coding: clamp(overall + codingBias, 20, 99),
    knowledge: clamp(overall + knowledgeBias, 20, 99),
    efficiency: clamp(overall + efficiencyBias, 20, 99),
  };
}

export function getTrainingEtaTicksPreview(state: GameState, model: AIModelProject): number | null {
  if (model.status !== 'training') return null;
  const remainingWork = Math.max(0, model.requiredWorkTflopsH - model.workCompletedTflopsH);
  if (remainingWork <= 0) return 0;

  const assignedServers = state.servers.filter(
    (s) =>
      model.assignedTrainingServerIds.includes(s.id) &&
      s.status !== 'faulted' &&
      s.workload === 'training',
  );
  if (assignedServers.length === 0) return null;

  let totalWorkPerTick = 0;
  for (const s of assignedServers) {
    const telemetry = state.facilities[s.facilityId]?.telemetry;
    const throttle = telemetry?.throttleFactor ?? 1;
    const powerCap = telemetry?.powerCapFactor ?? 1;
    const ioFactor = clamp(0.85 + 0.05 * s.stats.storageReadGbps, 0.75, 1.1);
    totalWorkPerTick += (s.stats.computeTflops * throttle * powerCap * ioFactor) / SIM_CONSTANTS.TICKS_PER_HOUR;
  }

  if (totalWorkPerTick <= 0.001) return null;
  return Math.ceil(remainingWork / totalWorkPerTick);
}

export function buildClusterGroupsPreview(
  state: GameState,
  facilityId?: FacilityId,
): ClusterGroup[] {
  const map = new Map<string, ClusterGroup>();
  const servers = facilityId
    ? state.servers.filter((s) => s.facilityId === facilityId)
    : state.servers;

  for (const server of servers) {
    const templateId = server.templateId ?? 'custom';
    const key = `${server.facilityId}:${templateId}:${server.workload}:${server.assignedProjectId ?? 'none'}`;
    let group = map.get(key);
    if (!group) {
      group = {
        key,
        facilityId: server.facilityId,
        templateId,
        workload: server.workload,
        assignedProjectId: server.assignedProjectId,
        activeCount: 0,
        faultedCount: 0,
        totalComputeTflops: 0,
        totalVramGb: 0,
        totalIdleWatts: 0,
        totalLoadWatts: 0,
        avgStorageReadGbps: 0,
      };
      map.set(key, group);
    }
    if (server.status === 'faulted') {
      group.faultedCount += 1;
    } else {
      group.activeCount += 1;
      group.totalComputeTflops += server.stats.computeTflops;
      group.totalVramGb += server.stats.vramGb;
      group.totalIdleWatts += server.stats.idleWatts;
      group.totalLoadWatts += server.stats.loadWatts;
      group.avgStorageReadGbps += server.stats.storageReadGbps;
    }
  }

  const groups = Array.from(map.values());
  for (const group of groups) {
    if (group.activeCount > 0) {
      group.avgStorageReadGbps = group.avgStorageReadGbps / group.activeCount;
    }
  }
  return groups;
}

export function getActiveTrainingModel(state: GameState): AIModelProject | null {
  return state.models.find((m) => m.status === 'training') ?? null;
}

export function getServerEffectiveGpuCount(server: ServerInstance): number {
  return getServerGpuCount(server.spec);
}

export function getBestPublishedModel(state: GameState): AIModelProject | null {
  const published = state.models.filter((m) => m.status === 'published');
  if (published.length === 0) return null;
  return published.reduce((best, cur) => {
    const curQ = cur.finalQuality?.overall ?? cur.estimatedQuality.overall;
    const bestQ = best.finalQuality?.overall ?? best.estimatedQuality.overall;
    return curQ > bestQ ? cur : best;
  });
}

export function getPlayerPriceIndex(state: GameState): number {
  const best = getBestPublishedModel(state);
  if (!best) return 50;
  return getApiPricingTier(best.priceTier).priceIndex;
}

/** Slice 0 omitted roomShort keys for metro-dc / campus-hq; fall back to facility names. */
export const FACILITY_ROOM_SHORT_KEY: Record<FacilityId, string> = {
  garage: 'facilityCard.roomShort.garage',
  'nave-b1': 'facilityCard.roomShort.naveB1',
  'office-c': 'facilityCard.roomShort.officeC',
  'metro-dc': 'facility.metroDc.name',
  'campus-hq': 'facility.campusHq.name',
};

const RACK_OBJECT_TYPES: ReadonlySet<string> = new Set([
  'floor_stand',
  'workbench_rack',
  'rack_12u',
  'rack_24u',
  'rack_42u',
  'rack_48u_hd',
]);

export function isRackObjectType(objectType: string): objectType is PlaceableObjectType {
  return RACK_OBJECT_TYPES.has(objectType);
}

export function countRecordQty(rec: Record<string, number>): number {
  return Object.values(rec).reduce((sum, n) => sum + n, 0);
}

export function availabilitySortRank(
  status: ComponentAvailabilityResult['status'],
): number {
  if (status === 'available') return 0;
  if (status === 'warning') return 1;
  return 2;
}

export function evaluatePartAvailability(
  state: GameState,
  part: HardwareComponent,
  ctx: EvaluateComponentAvailabilityContext = {},
): ComponentAvailabilityResult {
  return evaluateComponentAvailability(state, part, ctx);
}

export function getShopPartAvailability(
  state: GameState,
  part: HardwareComponent,
): ComponentAvailabilityResult {
  return evaluateComponentAvailability(state, part, {
    shopOnly: true,
    quantity: 1,
    buyMissingParts: true,
  });
}

export function formatAvailabilityReason(
  reason: AvailabilityReason,
  locale: GameLocale,
): string {
  switch (reason.code) {
    case 'research_locked':
      return t(
        'availability.researchLocked',
        { name: t(reason.researchNameKey, undefined, locale) },
        locale,
      );
    case 'incompatible_form_factor': {
      const detail = reason.detail ?? '';
      if (detail === 'RACK_6U' || detail === 'RACK_8U') {
        return t('availability.needsLargerChassis', undefined, locale);
      }
      return t('availability.incompatibleFormFactor', { detail }, locale);
    }
    case 'incompatible_socket':
      return t('availability.incompatibleSocket', { detail: reason.detail ?? '' }, locale);
    case 'incompatible_memory':
      return t('availability.incompatibleMemory', { detail: reason.detail ?? '' }, locale);
    case 'gpu_slots_full':
      return t('availability.gpuSlotsFull', undefined, locale);
    case 'ram_slots_full':
      return t('availability.ramSlotsFull', undefined, locale);
    case 'requires_liquid_cooling':
      return t('availability.requiresLiquidCooling', undefined, locale);
    case 'out_of_stock':
      return t('availability.outOfStock', { owned: reason.owned }, locale);
    case 'insufficient_funds':
      return t(
        'availability.needMore',
        { eur: formatCurrencyEUR(reason.shortfallEur, locale) },
        locale,
      );
    case 'power_warning':
      return t('availability.powerWarning', undefined, locale);
    case 'cooling_warning':
      return t('availability.coolingWarning', undefined, locale);
    default:
      return '';
  }
}

export function formatSoftWarningLabel(
  warning: ServerSoftWarning,
  locale: GameLocale,
): string {
  if (warning.code === 'ramBelowHalfVram') {
    return t('compat.softRamBelowHalfVram', warning.params, locale);
  }
  if (warning.code === 'lowNicForMultiNode') {
    return t('compat.softLowNic', warning.params, locale);
  }
  if (warning.code === 'lowStorageForDataset') {
    return t('hint.nvmeStaging', warning.params, locale);
  }
  return warning.code;
}

export function getBuildSoftWarnings(
  spec: ServerBuildSpec,
  stats: ServerComputedStats,
): ServerSoftWarning[] {
  return evaluateServerSoftWarnings(spec, stats);
}

export function getRackFreeUnits(state: GameState, rackId: string): number {
  const rack = state.racks.find((r) => r.id === rackId);
  if (!rack) return 0;
  return Math.max(0, rack.capacityU - getRackUsedUnitsPreview(state, rackId));
}

export function getMaxFitForChassis(
  state: GameState,
  rackId: string,
  chassis: HardwareComponent | undefined,
  excludeServerId?: string,
): number {
  return getMaxServersFittingInRack(state, rackId, chassis, excludeServerId);
}

export function getAdjustedPartPrice(state: GameState, part: HardwareComponent): number {
  return getEffectiveComponentPrice(state, part);
}

export function getPublishedModels(state: GameState): AIModelProject[] {
  return state.models.filter((m) => m.status === 'published');
}

export function specPartQuantity(spec: ServerBuildSpec, part: HardwareComponent): number {
  if (part.slot === 'cpu') return Math.max(1, spec.cpuCount || 1);
  if (part.slot === 'ram') return Math.max(1, spec.ramCount || 1);
  if (part.slot === 'gpu') return Math.max(1, spec.gpuCount || 1);
  if (part.slot === 'storage') return Math.max(1, spec.storageCount || 1);
  if (part.slot === 'psu') return Math.max(1, spec.psuCount || 1);
  return 1;
}
