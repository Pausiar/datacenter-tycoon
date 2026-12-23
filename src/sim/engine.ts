import { getComponentById } from '@/data/components';
import { getPlaceableById } from '@/data/facilities';
import { evaluateBuildReadiness, getEffectiveComponentPrice } from './availability';
import { getRackUsedUnits, getServerRackUnits } from './cluster';
import {
  calculateMissingParts,
  cloneBuildSpec,
  createServerInstanceRecord,
  createServerTemplateRecord,
  evaluateServerBuild,
  getSpecPartList,
} from './compatibility';
import { SIM_CONSTANTS } from './contracts';
import type { SimEngineApi } from './contracts';
import {
  accumulateTickElectricity,
  buyComponent,
  buyDataset,
  buyFacility,
  closeDayEconomy,
  closeMonthEconomy,
  repayLoanEarly,
  sellComponent,
  sellServer,
  takeLoan,
  upgradeFacilityPower,
} from './economy';
import {
  dismissEventModal,
  resolveEvent,
  setEventsEnabled,
  stepEventsDaily,
  stepEventsTick,
} from './events';
import {
  cloneRack,
  ensureFloorStandForServer,
  moveObject,
  placeObject,
  removeObject,
  rotateObject,
} from './grid';
import {
  acceptContract,
  allocateServerWorkload,
  batchSetServerWorkload,
  reassignContractModel,
  resyncInferenceAssignments,
  setModelPriceTier,
  setServerInferenceAssignments,
  settleDailyContracts,
  stepInference,
} from './inference';
import { pushNotification, roundTo } from './notifications';
import { maintainServer, repairServer, stepFacilityPhysics } from './physics';
import {
  cancelResearch,
  generateSyntheticDataset,
  hasResearch,
  startResearch,
  stepResearchTick,
} from './research';
import { recalculateMarketShares, stepRivalsDaily } from './rivals';
import {
  assignEmployeeFacility,
  assignEmployeeProject,
  cancelAutoBuild,
  enqueueAutoBuild,
  fireEmployee,
  getResearcherDailyRpRate,
  giveEmployeeBonus,
  hireEmployee,
  raiseEmployeeSalary,
  refreshCandidates,
  setAutomationSettings,
  stepStaffAutomation,
  stepStaffDaily,
  trainEmployee,
} from './staff';
import { discardModel, publishModel, startTraining, stepTraining } from './training';
import type {
  ActionResult,
  ComponentSlot,
  FacilityId,
  GameAction,
  GameState,
  ServerBuildSpec,
} from './types';

function areSpecsEquivalent(a: ServerBuildSpec, b: ServerBuildSpec): boolean {
  const partsA = getSpecPartList(a);
  const partsB = getSpecPartList(b);
  if (partsA.length !== partsB.length) return false;
  const countsA = new Map<string, number>();
  for (const p of partsA) countsA.set(p.componentId, (countsA.get(p.componentId) ?? 0) + p.quantity);
  for (const p of partsB) {
    const remaining = (countsA.get(p.componentId) ?? 0) - p.quantity;
    if (remaining < 0) return false;
    countsA.set(p.componentId, remaining);
  }
  for (const qty of countsA.values()) {
    if (qty !== 0) return false;
  }
  return true;
}

function resolveMissingPartsCost(
  state: GameState,
  missing: ReturnType<typeof calculateMissingParts>['missing'],
): { ok: true; costEur: number } | { ok: false; errorCode: string; errorParams?: Record<string, string | number> } {
  let missingCostEur = 0;

  for (const entry of missing) {
    const comp = getComponentById(entry.componentId);
    if (!comp) {
      return { ok: false, errorCode: 'error.invalidComponent' };
    }
    if (comp.requiresResearchId && !hasResearch(state, comp.requiresResearchId)) {
      return {
        ok: false,
        errorCode: 'error.researchLocked',
        errorParams: { nodeId: comp.requiresResearchId },
      };
    }
    missingCostEur += getEffectiveComponentPrice(state, comp) * entry.quantity;
  }

  return { ok: true, costEur: roundTo(missingCostEur, 2) };
}

function assembleServer(
  state: GameState,
  params: {
    name: string;
    spec: ServerBuildSpec;
    rackId: string;
    facilityId: FacilityId;
    autoPlaceOnFloor?: boolean;
    templateId: string | null;
    saveAsTemplate?: boolean;
    templateName?: string;
    buyMissingParts?: boolean;
    quantity?: number;
  },
): ActionResult {
  const quantity = Math.max(1, Math.floor(params.quantity ?? 1));
  if (quantity > 1) {
    return assembleServersBulk(state, { ...params, quantity });
  }

  const facility = state.facilities[params.facilityId];
  if (!facility || !facility.unlocked) {
    return { state, ok: false, errorCode: 'error.facilityLocked' };
  }

  const evalResult = evaluateServerBuild(params.spec);
  if (!evalResult.valid) {
    return { state, ok: false, errorCode: 'error.invalidBuild' };
  }

  const requiredU = getServerRackUnits(params.spec);
  if (!params.autoPlaceOnFloor) {
    const rack = state.racks.find(
      (r) => r.id === params.rackId && r.facilityId === params.facilityId,
    );
    if (!rack) {
      return { state, ok: false, errorCode: 'error.invalidRack' };
    }
    if (getRackUsedUnits(state, rack.id) + requiredU > rack.capacityU) {
      return { state, ok: false, errorCode: 'error.invalidRack' };
    }
  }

  const parts = getSpecPartList(params.spec);
  for (const part of parts) {
    if (!getComponentById(part.componentId)) {
      return { state, ok: false, errorCode: 'error.invalidComponent' };
    }
  }

  const { missing } = calculateMissingParts(params.spec, state.inventory);
  if (missing.length > 0 && !params.buyMissingParts) {
    return { state, ok: false, errorCode: 'error.insufficientInventory' };
  }

  const missingPricing = resolveMissingPartsCost(state, missing);
  if (!missingPricing.ok) {
    return {
      state,
      ok: false,
      errorCode: missingPricing.errorCode,
      errorParams: missingPricing.errorParams,
    };
  }
  const missingCostEur = missingPricing.costEur;

  if (missingCostEur > 0 && state.economy.balanceEur < missingCostEur) {
    return { state, ok: false, errorCode: 'error.insufficientFunds' };
  }

  let workingState = state;
  let resolvedRackId = params.rackId;
  if (params.autoPlaceOnFloor) {
    const ensured = ensureFloorStandForServer(state, params.facilityId, requiredU);
    if (!ensured.ok || !ensured.rackId) {
      return { state, ok: false, errorCode: ensured.errorCode ?? 'error.noFreeFloorTile' };
    }
    workingState = ensured.state;
    resolvedRackId = ensured.rackId;
  }

  const rack = workingState.racks.find(
    (r) => r.id === resolvedRackId && r.facilityId === params.facilityId,
  );
  if (!rack || getRackUsedUnits(workingState, rack.id) + requiredU > rack.capacityU) {
    return { state, ok: false, errorCode: 'error.invalidRack' };
  }

  const nextInventory = { ...workingState.inventory };
  for (const part of parts) {
    const owned = nextInventory[part.componentId] ?? 0;
    const remaining = owned - part.quantity;
    if (remaining > 0) {
      nextInventory[part.componentId] = remaining;
    } else {
      delete nextInventory[part.componentId];
    }
  }

  let nextTemplates = workingState.templates;
  let nextTemplateIdCounter = workingState.nextIds.template;
  let resolvedTemplateId = params.templateId;

  if (params.saveAsTemplate) {
    const tplId = `tpl_${nextTemplateIdCounter}`;
    const tplName = params.templateName?.trim() || params.name.trim() || `Plantilla ${nextTemplateIdCounter}`;
    const tpl = createServerTemplateRecord(tplId, tplName, params.spec, workingState.clock.day);
    nextTemplates = [...nextTemplates, tpl];
    nextTemplateIdCounter += 1;
    resolvedTemplateId = tplId;
  }

  const serverId = `srv_${workingState.nextIds.server}`;
  const serverName = params.name.trim() || `SRV-${String(workingState.nextIds.server).padStart(3, '0')}`;
  const server = createServerInstanceRecord({
    id: serverId,
    name: serverName,
    templateId: resolvedTemplateId,
    facilityId: params.facilityId,
    rackId: rack.id,
    spec: params.spec,
    stats: evalResult.stats,
    createdAtDay: workingState.clock.day,
  });

  let nextState: GameState = {
    ...workingState,
    inventory: nextInventory,
    templates: nextTemplates,
    servers: [...workingState.servers, server],
    racks: workingState.racks.map((r) =>
      r.id === rack.id ? { ...r, serverIds: [...r.serverIds, serverId] } : r,
    ),
    economy: {
      ...workingState.economy,
      balanceEur: roundTo(workingState.economy.balanceEur - missingCostEur, 2),
      dayAccumulator: {
        ...workingState.economy.dayAccumulator,
        capexEur: roundTo(workingState.economy.dayAccumulator.capexEur + missingCostEur, 2),
      },
      lifetimeExpensesEur: roundTo(workingState.economy.lifetimeExpensesEur + missingCostEur, 2),
    },
    nextIds: {
      ...workingState.nextIds,
      server: workingState.nextIds.server + 1,
      template: nextTemplateIdCounter,
    },
    flags: {
      ...workingState.flags,
      firstServerBuilt: true,
    },
  };

  nextState = pushNotification(nextState, {
    severity: 'success',
    type: 'hardware',
    code: 'notif.serverBuilt',
    params: { name: serverName },
  });

  return { state: nextState, ok: true };
}

function assembleServersBulk(
  state: GameState,
  params: {
    name: string;
    spec: ServerBuildSpec;
    rackId: string;
    facilityId: FacilityId;
    autoPlaceOnFloor?: boolean;
    templateId: string | null;
    saveAsTemplate?: boolean;
    templateName?: string;
    buyMissingParts?: boolean;
    quantity: number;
  },
): ActionResult {
  const readiness = evaluateBuildReadiness(state, params.spec, {
    targetRackId: params.autoPlaceOnFloor ? null : params.rackId,
    targetFacilityId: params.facilityId,
    quantity: params.quantity,
    buyMissingParts: Boolean(params.buyMissingParts),
  });
  if (!readiness.ok) {
    return {
      state,
      ok: false,
      errorCode: readiness.blockingReasonCode ?? 'error.invalidBuild',
      errorParams: readiness.blockingParams,
    };
  }

  let working = state;
  const baseName = params.name.trim();
  for (let i = 0; i < params.quantity; i++) {
    const result = assembleServer(working, {
      ...params,
      quantity: 1,
      name:
        i === 0
          ? params.name
          : baseName
            ? `${baseName}-${String(i + 1).padStart(2, '0')}`
            : '',
      saveAsTemplate: i === 0 ? params.saveAsTemplate : false,
      templateName: i === 0 ? params.templateName : undefined,
    });
    if (!result.ok) {
      return {
        state,
        ok: false,
        errorCode: result.errorCode,
        errorParams: result.errorParams,
      };
    }
    working = result.state;
  }

  return { state: working, ok: true };
}

function modifyServerParts(
  state: GameState,
  params: {
    serverId: string;
    nextSpec: ServerBuildSpec;
    buyMissingParts?: boolean;
  },
): ActionResult {
  const server = state.servers.find((s) => s.id === params.serverId);
  if (!server) {
    return { state, ok: false, errorCode: 'error.serverNotFound' };
  }

  const normalizedNextSpec = cloneBuildSpec(params.nextSpec);
  const evalResult = evaluateServerBuild(normalizedNextSpec);
  if (!evalResult.valid) {
    return { state, ok: false, errorCode: 'error.invalidBuild' };
  }

  const newParts = getSpecPartList(normalizedNextSpec);
  for (const part of newParts) {
    if (!getComponentById(part.componentId)) {
      return { state, ok: false, errorCode: 'error.invalidComponent' };
    }
  }

  const rack = state.racks.find((r) => r.id === server.rackId);
  const oldRequiredU = getServerRackUnits(server.spec);
  const newRequiredU = getServerRackUnits(normalizedNextSpec);
  if (rack && getRackUsedUnits(state, rack.id) - oldRequiredU + newRequiredU > rack.capacityU) {
    return { state, ok: false, errorCode: 'error.noSpaceInRack' };
  }

  const poolInventory: Record<string, number> = { ...state.inventory };
  for (const part of getSpecPartList(server.spec)) {
    poolInventory[part.componentId] = (poolInventory[part.componentId] ?? 0) + part.quantity;
  }

  const { missing } = calculateMissingParts(normalizedNextSpec, poolInventory);
  if (missing.length > 0 && !params.buyMissingParts) {
    return { state, ok: false, errorCode: 'error.insufficientInventory' };
  }

  const missingPricing = resolveMissingPartsCost(state, missing);
  if (!missingPricing.ok) {
    return {
      state,
      ok: false,
      errorCode: missingPricing.errorCode,
      errorParams: missingPricing.errorParams,
    };
  }
  const missingCostEur = missingPricing.costEur;

  if (missingCostEur > 0 && state.economy.balanceEur < missingCostEur) {
    return { state, ok: false, errorCode: 'error.insufficientFunds' };
  }

  const nextInventory: Record<string, number> = { ...poolInventory };
  for (const part of newParts) {
    const available = nextInventory[part.componentId] ?? 0;
    const remaining = available - part.quantity;
    if (remaining > 0) {
      nextInventory[part.componentId] = remaining;
    } else {
      delete nextInventory[part.componentId];
    }
  }

  const specChanged = !areSpecsEquivalent(server.spec, normalizedNextSpec);
  let nextState: GameState = {
    ...state,
    inventory: nextInventory,
    servers: state.servers.map((s) =>
      s.id === server.id
        ? {
            ...s,
            templateId: specChanged ? null : s.templateId,
            spec: normalizedNextSpec,
            stats: { ...evalResult.stats },
          }
        : s,
    ),
    economy: {
      ...state.economy,
      balanceEur: roundTo(state.economy.balanceEur - missingCostEur, 2),
      dayAccumulator: {
        ...state.economy.dayAccumulator,
        capexEur: roundTo(state.economy.dayAccumulator.capexEur + missingCostEur, 2),
      },
      lifetimeExpensesEur: roundTo(state.economy.lifetimeExpensesEur + missingCostEur, 2),
    },
  };

  if (nextState.facilities[server.facilityId]?.unlocked) {
    nextState = stepFacilityPhysics(nextState, server.facilityId).state;
  }

  nextState = pushNotification(nextState, {
    severity: 'info',
    type: 'hardware',
    code: 'notif.serverPartsModified',
    params: { name: server.name },
  });

  return { state: nextState, ok: true };
}

function stripServerPart(
  state: GameState,
  serverId: string,
  slot: ComponentSlot,
  sellDirectly?: boolean,
): ActionResult {
  const server = state.servers.find((s) => s.id === serverId);
  if (!server) {
    return { state, ok: false, errorCode: 'error.serverNotFound' };
  }

  const nextSpec = cloneBuildSpec(server.spec);
  let removedComponentId: string | null = null;

  switch (slot) {
    case 'network':
      if (!nextSpec.networkId) {
        return { state, ok: false, errorCode: 'error.invalidComponent' };
      }
      removedComponentId = nextSpec.networkId;
      nextSpec.networkId = null;
      break;

    case 'gpu':
      if (!nextSpec.gpuId || nextSpec.gpuCount <= 0) {
        return { state, ok: false, errorCode: 'error.invalidComponent' };
      }
      removedComponentId = nextSpec.gpuId;
      nextSpec.gpuCount -= 1;
      if (nextSpec.gpuCount <= 0) {
        nextSpec.gpuId = null;
        nextSpec.gpuCount = 0;
      }
      break;

    case 'cpu':
      if (!nextSpec.cpuId || nextSpec.cpuCount <= 1) {
        return { state, ok: false, errorCode: 'error.cannotStripRequiredPart' };
      }
      removedComponentId = nextSpec.cpuId;
      nextSpec.cpuCount -= 1;
      break;

    case 'ram':
      if (!nextSpec.ramId || nextSpec.ramCount <= 1) {
        return { state, ok: false, errorCode: 'error.cannotStripRequiredPart' };
      }
      removedComponentId = nextSpec.ramId;
      nextSpec.ramCount -= 1;
      break;

    case 'storage':
      if (!nextSpec.storageId || nextSpec.storageCount <= 1) {
        return { state, ok: false, errorCode: 'error.cannotStripRequiredPart' };
      }
      removedComponentId = nextSpec.storageId;
      nextSpec.storageCount -= 1;
      break;

    case 'psu':
      if (!nextSpec.psuId || nextSpec.psuCount <= 1) {
        return { state, ok: false, errorCode: 'error.cannotStripRequiredPart' };
      }
      removedComponentId = nextSpec.psuId;
      nextSpec.psuCount -= 1;
      break;

    case 'chassis':
    case 'motherboard':
    case 'cooling':
      return { state, ok: false, errorCode: 'error.cannotStripRequiredPart' };
  }

  const removedComp = getComponentById(removedComponentId);
  if (!removedComp) {
    return { state, ok: false, errorCode: 'error.invalidComponent' };
  }

  const evalResult = evaluateServerBuild(nextSpec);
  if (!evalResult.valid) {
    return { state, ok: false, errorCode: 'error.cannotStripRequiredPart' };
  }

  const saleEur = sellDirectly
    ? roundTo(removedComp.priceEur * state.economy.hardwareResaleFactor, 2)
    : 0;
  const nextInventory = sellDirectly
    ? state.inventory
    : {
        ...state.inventory,
        [removedComponentId]: (state.inventory[removedComponentId] ?? 0) + 1,
      };

  let nextState: GameState = {
    ...state,
    inventory: nextInventory,
    servers: state.servers.map((s) =>
      s.id === server.id
        ? {
            ...s,
            templateId: null,
            spec: nextSpec,
            stats: { ...evalResult.stats },
          }
        : s,
    ),
    economy: sellDirectly
      ? {
          ...state.economy,
          balanceEur: roundTo(state.economy.balanceEur + saleEur, 2),
          dayAccumulator: {
            ...state.economy.dayAccumulator,
            hardwareSalesEur: roundTo(state.economy.dayAccumulator.hardwareSalesEur + saleEur, 2),
          },
          lifetimeRevenueEur: roundTo(state.economy.lifetimeRevenueEur + saleEur, 2),
        }
      : state.economy,
  };

  if (nextState.facilities[server.facilityId]?.unlocked) {
    nextState = stepFacilityPhysics(nextState, server.facilityId).state;
  }

  nextState = pushNotification(nextState, {
    severity: 'info',
    type: 'hardware',
    code: 'notif.serverPartStripped',
    params: { name: server.name, slot },
  });

  return { state: nextState, ok: true };
}

function moveServerToRack(
  state: GameState,
  serverId: string,
  targetFacilityId: FacilityId,
  targetRackId: string,
  autoPlaceOnFloor?: boolean,
): ActionResult {
  const server = state.servers.find((s) => s.id === serverId);
  if (!server) {
    return { state, ok: false, errorCode: 'error.invalidComponent' };
  }

  const targetFacility = state.facilities[targetFacilityId];
  if (!targetFacility || !targetFacility.unlocked) {
    return { state, ok: false, errorCode: 'error.facilityLocked' };
  }

  const requiredU = getServerRackUnits(server.spec);
  let workingState = state;
  let resolvedRackId = targetRackId;
  if (autoPlaceOnFloor) {
    const ensured = ensureFloorStandForServer(state, targetFacilityId, requiredU, server.rackId);
    if (!ensured.ok || !ensured.rackId) {
      return { state, ok: false, errorCode: ensured.errorCode ?? 'error.noFreeFloorTile' };
    }
    workingState = ensured.state;
    resolvedRackId = ensured.rackId;
  }

  const targetRack = workingState.racks.find(
    (r) => r.id === resolvedRackId && r.facilityId === targetFacilityId,
  );
  if (!targetRack) {
    return { state, ok: false, errorCode: 'error.invalidRack' };
  }

  if (server.rackId === targetRack.id && server.facilityId === targetFacilityId) {
    return { state, ok: true };
  }

  if (getRackUsedUnits(workingState, targetRack.id) + requiredU > targetRack.capacityU) {
    return { state, ok: false, errorCode: 'error.noSpaceInRack' };
  }

  const oldFacilityId = server.facilityId;
  const oldRackId = server.rackId;

  let nextState: GameState = {
    ...workingState,
    servers: workingState.servers.map((s) =>
      s.id === serverId
        ? { ...s, facilityId: targetFacilityId, rackId: targetRack.id }
        : s,
    ),
    racks: workingState.racks.map((r) => {
      if (r.id === oldRackId) {
        return { ...r, serverIds: r.serverIds.filter((id) => id !== serverId) };
      }
      if (r.id === targetRack.id) {
        return { ...r, serverIds: [...r.serverIds, serverId] };
      }
      return r;
    }),
  };

  if (nextState.facilities[oldFacilityId]?.unlocked) {
    nextState = stepFacilityPhysics(nextState, oldFacilityId).state;
  }
  if (targetFacilityId !== oldFacilityId) {
    nextState = stepFacilityPhysics(nextState, targetFacilityId).state;
  }

  nextState = pushNotification(nextState, {
    severity: 'info',
    type: 'hardware',
    code: 'notif.serverMoved',
    params: { name: server.name, rack: targetRack.label },
  });

  return { state: nextState, ok: true };
}

function disassembleServer(state: GameState, serverId: string): ActionResult {
  const server = state.servers.find((s) => s.id === serverId);
  if (!server) {
    return { state, ok: false, errorCode: 'error.invalidComponent' };
  }

  const parts = getSpecPartList(server.spec);
  const nextInventory = { ...state.inventory };
  for (const part of parts) {
    nextInventory[part.componentId] = (nextInventory[part.componentId] ?? 0) + part.quantity;
  }

  let nextState: GameState = {
    ...state,
    inventory: nextInventory,
    servers: state.servers.filter((s) => s.id !== serverId),
    racks: state.racks.map((r) =>
      r.id === server.rackId
        ? { ...r, serverIds: r.serverIds.filter((id) => id !== serverId) }
        : r,
    ),
    models: state.models.map((m) => ({
      ...m,
      assignedTrainingServerIds: m.assignedTrainingServerIds.filter((id) => id !== serverId),
      assignedInferenceServerIds: m.assignedInferenceServerIds.filter((id) => id !== serverId),
    })),
  };

  nextState = pushNotification(nextState, {
    severity: 'info',
    type: 'hardware',
    code: 'notif.serverDisassembled',
    params: { name: server.name },
  });

  return { state: resyncInferenceAssignments(nextState), ok: true };
}

export function stepTick(state: GameState): GameState {
  let nextState = state;

  // 1. Physics per unlocked facility
  for (const facId of Object.keys(nextState.facilities) as FacilityId[]) {
    if (!nextState.facilities[facId].unlocked) continue;
    nextState = stepFacilityPhysics(nextState, facId).state;
  }

  // 2. Accumulate electricity & PUE samples
  nextState = accumulateTickElectricity(nextState);

  // 3. Advance AI training projects
  nextState = stepTraining(nextState);

  // 4. Compute inference capacity, demand, SLA, and API revenue run-rate
  nextState = stepInference(nextState);

  // 5. Sync RP generation rate from staff + founder and advance R&D
  const dailyRpRate = getResearcherDailyRpRate(nextState);
  if (nextState.research.dailyRpRate !== dailyRpRate) {
    nextState = {
      ...nextState,
      research: {
        ...nextState.research,
        dailyRpRate,
      },
    };
  }
  nextState = stepResearchTick(nextState);

  // 6. Tick active events countdowns
  nextState = stepEventsTick(nextState);

  // 7. Run staff auto-repair / preventive maintenance within daily budget
  if (
    nextState.automation.autoRepairEnabled ||
    nextState.automation.autoMaintainThreshold > 0
  ) {
    nextState = stepStaffAutomation(nextState);
  }

  // 8. Advance simulation clock; settle daily/monthly ledgers on day rollover
  const nextTickInDay = nextState.clock.tickInDay + 1;
  const nextTotalTicks = nextState.clock.totalTicks + 1;

  if (nextTickInDay >= SIM_CONSTANTS.TICKS_PER_DAY) {
    nextState = settleDailyContracts(nextState);
    nextState = stepRivalsDaily(nextState);
    nextState = stepStaffDaily(nextState);
    nextState = stepEventsDaily(nextState);

    if (nextState.economy.daysSinceLastRent + 1 >= SIM_CONSTANTS.DAYS_PER_MONTH) {
      nextState = closeMonthEconomy(nextState);
    }

    nextState = closeDayEconomy(nextState);

    nextState = {
      ...nextState,
      clock: {
        ...nextState.clock,
        day: nextState.clock.day + 1,
        tickInDay: 0,
        totalTicks: nextTotalTicks,
      },
    };
  } else {
    nextState = {
      ...nextState,
      clock: {
        ...nextState.clock,
        tickInDay: nextTickInDay,
        totalTicks: nextTotalTicks,
      },
    };
  }

  return nextState;
}

export function stepTicks(state: GameState, count: number): GameState {
  const safeSteps = Math.max(0, Math.floor(count));
  let current = state;
  for (let i = 0; i < safeSteps; i++) {
    current = stepTick(current);
  }
  return current;
}

export function applyAction(state: GameState, action: GameAction): ActionResult {
  switch (action.type) {
    case 'BUY_COMPONENT':
      return buyComponent(state, action.componentId, action.quantity);

    case 'SELL_COMPONENT':
      return sellComponent(state, action.componentId, action.quantity);

    case 'ASSEMBLE_SERVER':
      return assembleServer(state, {
        name: action.name,
        spec: action.spec,
        rackId: action.rackId,
        facilityId: action.facilityId,
        autoPlaceOnFloor: action.autoPlaceOnFloor,
        templateId: null,
        saveAsTemplate: action.saveAsTemplate,
        templateName: action.templateName,
        buyMissingParts: action.buyMissingParts,
        quantity: action.quantity,
      });

    case 'DUPLICATE_FROM_TEMPLATE': {
      const tpl = state.templates.find((t) => t.id === action.templateId);
      if (!tpl) {
        return { state, ok: false, errorCode: 'error.invalidBuild' };
      }
      const fallbackName = `${tpl.name}-${String(state.nextIds.server).padStart(3, '0')}`;
      return assembleServer(state, {
        name: action.name?.trim() || fallbackName,
        spec: tpl.spec,
        rackId: action.rackId,
        facilityId: action.facilityId,
        autoPlaceOnFloor: action.autoPlaceOnFloor,
        templateId: tpl.id,
        buyMissingParts: action.buyMissingParts,
        quantity: action.quantity,
      });
    }

    case 'MODIFY_SERVER_PARTS':
      return modifyServerParts(state, {
        serverId: action.serverId,
        nextSpec: action.nextSpec,
        buyMissingParts: action.buyMissingParts,
      });

    case 'STRIP_SERVER_PART':
      return stripServerPart(
        state,
        action.serverId,
        action.slot,
        action.sellDirectly,
      );

    case 'SAVE_TEMPLATE': {
      const evalResult = evaluateServerBuild(action.spec);
      if (!evalResult.valid) {
        return { state, ok: false, errorCode: 'error.invalidBuild' };
      }
      const tplId = `tpl_${state.nextIds.template}`;
      const tplName = action.name.trim() || `Plantilla ${state.nextIds.template}`;
      const tpl = createServerTemplateRecord(tplId, tplName, action.spec, state.clock.day);
      return {
        state: {
          ...state,
          templates: [...state.templates, tpl],
          nextIds: {
            ...state.nextIds,
            template: state.nextIds.template + 1,
          },
        },
        ok: true,
      };
    }

    case 'DELETE_TEMPLATE':
      return {
        state: {
          ...state,
          templates: state.templates.filter((t) => t.id !== action.templateId),
        },
        ok: true,
      };

    case 'SELL_SERVER': {
      const server = state.servers.find((s) => s.id === action.serverId);
      const sellResult = sellServer(state, action.serverId);
      if (!sellResult.ok) return sellResult;
      const nextState =
        server && sellResult.state.facilities[server.facilityId]?.unlocked
          ? stepFacilityPhysics(sellResult.state, server.facilityId).state
          : sellResult.state;
      return { state: resyncInferenceAssignments(nextState), ok: true };
    }

    case 'REPAIR_SERVER':
      return repairServer(state, action.serverId);

    case 'MAINTAIN_SERVER':
      return maintainServer(state, action.serverId);

    case 'ASSIGN_SERVER_WORKLOAD':
      return allocateServerWorkload(state, action.serverId, action.workload, action.projectId);

    case 'SET_SERVER_INFERENCE_ASSIGNMENTS':
      return setServerInferenceAssignments(state, action.serverId, action.assignments);

    case 'BATCH_SET_SERVER_WORKLOAD':
      return batchSetServerWorkload(state, action.serverIds, action.workload, action.projectId);

    case 'CLONE_RACK':
      return cloneRack(
        state,
        action.sourceRackId,
        action.targetFacilityId,
        action.gridX,
        action.gridY,
        action.rotation,
        action.buyMissingParts,
        action.copyInferenceAssignments ?? false,
      );

    case 'PLACE_OBJECT': {
      const def = getPlaceableById(action.objectType);
      if (def?.requiresResearchId && !hasResearch(state, def.requiresResearchId)) {
        return {
          state,
          ok: false,
          errorCode: 'error.researchLocked',
          errorParams: { nodeId: def.requiresResearchId },
        };
      }
      return placeObject(
        state,
        action.facilityId,
        action.objectType,
        action.gridX,
        action.gridY,
        action.rotation,
      );
    }

    case 'REMOVE_OBJECT':
      return removeObject(state, action.facilityId, action.itemId);

    case 'MOVE_OBJECT': {
      const moveResult = moveObject(
        state,
        action.facilityId,
        action.itemId,
        action.gridX,
        action.gridY,
        action.rotation,
      );
      if (!moveResult.ok) return moveResult;
      return {
        state: stepFacilityPhysics(moveResult.state, action.facilityId).state,
        ok: true,
      };
    }

    case 'ROTATE_OBJECT':
      return rotateObject(state, action.facilityId, action.itemId, action.rotation);

    case 'UPGRADE_FACILITY_POWER':
      return upgradeFacilityPower(state, action.facilityId, action.upgradeId);

    case 'BUY_FACILITY':
      return buyFacility(state, action.facilityId);

    case 'SWITCH_FACILITY': {
      const facility = state.facilities[action.facilityId];
      if (!facility || !facility.unlocked) {
        return { state, ok: false, errorCode: 'error.facilityLocked' };
      }
      return {
        state: {
          ...state,
          activeFacilityId: action.facilityId,
        },
        ok: true,
      };
    }

    case 'BUY_DATASET':
      return buyDataset(state, action.datasetId);

    case 'START_TRAINING':
      return startTraining(
        state,
        action.name,
        action.size,
        action.specialty,
        action.datasetId,
        action.serverIds,
      );

    case 'PUBLISH_MODEL': {
      const pubResult = publishModel(state, action.modelId, action.priceTier);
      if (!pubResult.ok) return pubResult;
      return {
        state: recalculateMarketShares(pubResult.state),
        ok: true,
      };
    }

    case 'SET_MODEL_PRICE_TIER': {
      const tierResult = setModelPriceTier(state, action.modelId, action.priceTier);
      if (!tierResult.ok) return tierResult;
      return {
        state: recalculateMarketShares(tierResult.state),
        ok: true,
      };
    }

    case 'DISCARD_MODEL': {
      const discardResult = discardModel(state, action.modelId);
      if (!discardResult.ok) return discardResult;
      return {
        state: resyncInferenceAssignments(recalculateMarketShares(discardResult.state)),
        ok: true,
      };
    }

    case 'ACCEPT_CONTRACT':
      return acceptContract(state, action.offerId, action.modelId);

    case 'REASSIGN_CONTRACT_MODEL':
      return reassignContractModel(state, action.contractId, action.modelId);

    case 'TAKE_LOAN':
      return takeLoan(state, action.offerId);

    case 'REPAY_LOAN_EARLY':
      return repayLoanEarly(state, action.loanId);

    case 'SET_TUTORIAL_COMPLETED':
      return {
        state: {
          ...state,
          flags: {
            ...state.flags,
            tutorialCompleted: Boolean(action.completed),
          },
        },
        ok: true,
      };

    case 'SET_COMPANY_NAME': {
      const trimmed = action.name.trim();
      if (!trimmed) {
        return { state, ok: false, errorCode: 'error.invalidComponent' };
      }
      return {
        state: {
          ...state,
          companyName: trimmed,
        },
        ok: true,
      };
    }

    case 'SET_LOCALE':
      return {
        state: {
          ...state,
          locale: action.locale,
        },
        ok: true,
      };

    case 'MARK_NOTIFICATION_READ':
      return {
        state: {
          ...state,
          notifications: state.notifications.map((n) =>
            n.id === action.notificationId ? { ...n, read: true } : n,
          ),
        },
        ok: true,
      };

    case 'MARK_ALL_NOTIFICATIONS_READ':
      return {
        state: {
          ...state,
          notifications: state.notifications.map((n) => ({ ...n, read: true })),
        },
        ok: true,
      };

    case 'CLEAR_NOTIFICATIONS':
      return {
        state: {
          ...state,
          notifications: [],
        },
        ok: true,
      };

    case 'MOVE_SERVER_TO_RACK':
      return moveServerToRack(
        state,
        action.serverId,
        action.targetFacilityId,
        action.targetRackId,
        action.autoPlaceOnFloor,
      );

    case 'DISASSEMBLE_SERVER':
      return disassembleServer(state, action.serverId);

    case 'HIRE_EMPLOYEE':
      return hireEmployee(state, action.candidateId, action.assignedFacilityId);

    case 'FIRE_EMPLOYEE':
      return fireEmployee(state, action.employeeId);

    case 'REFRESH_CANDIDATES':
      return refreshCandidates(state);

    case 'GIVE_EMPLOYEE_BONUS':
      return giveEmployeeBonus(state, action.employeeId, action.amountEur);

    case 'RAISE_EMPLOYEE_SALARY':
      return raiseEmployeeSalary(state, action.employeeId);

    case 'TRAIN_EMPLOYEE':
      return trainEmployee(state, action.employeeId);

    case 'ASSIGN_EMPLOYEE_FACILITY':
      return assignEmployeeFacility(state, action.employeeId, action.facilityId);

    case 'ASSIGN_EMPLOYEE_PROJECT':
      return assignEmployeeProject(state, action.employeeId, action.projectId);

    case 'SET_AUTOMATION_SETTINGS':
      return setAutomationSettings(state, action.settings);

    case 'ENQUEUE_AUTO_BUILD':
      return enqueueAutoBuild(state, {
        templateId: action.templateId,
        facilityId: action.facilityId,
        targetRackId: action.targetRackId,
        quantity: action.quantity,
        buyMissingParts: action.buyMissingParts,
      });

    case 'CANCEL_AUTO_BUILD':
      return cancelAutoBuild(state, action.orderId);

    case 'START_RESEARCH':
      return startResearch(state, action.nodeId);

    case 'CANCEL_RESEARCH':
      return cancelResearch(state, action.nodeId);

    case 'GENERATE_SYNTHETIC_DATASET':
      return generateSyntheticDataset(state, {
        name: action.name,
        specialty: action.specialty,
      });

    case 'RESOLVE_EVENT':
      return resolveEvent(state, action.eventId, action.choiceId);

    case 'DISMISS_EVENT_MODAL':
      return {
        state: dismissEventModal(state),
        ok: true,
      };

    case 'SET_EVENTS_ENABLED':
      return {
        state: setEventsEnabled(state, action.enabled),
        ok: true,
      };

    default:
      return { state, ok: false, errorCode: 'error.invalidComponent' };
  }
}

export const dispatchAction = applyAction;

export const simEngine: SimEngineApi = {
  stepTick,
  stepTicks,
  applyAction,
};
