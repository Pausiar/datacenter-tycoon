import { getComponentById } from '@/data/components';
import { getRackUsedUnits, getServerRackUnits } from './cluster';
import {
  calculateMissingParts,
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
  sellComponent,
  sellServer,
  upgradeFacilityPower,
} from './economy';
import { placeObject, removeObject, rotateObject } from './grid';
import {
  acceptContract,
  allocateServerWorkload,
  setModelPriceTier,
  settleDailyContracts,
  stepInference,
} from './inference';
import { pushNotification, roundTo } from './notifications';
import { maintainServer, repairServer, stepFacilityPhysics } from './physics';
import { recalculateMarketShares, stepRivalsDaily } from './rivals';
import { publishModel, startTraining, stepTraining } from './training';
import type {
  ActionResult,
  FacilityId,
  GameAction,
  GameState,
  ServerBuildSpec,
} from './types';

function assembleServer(
  state: GameState,
  params: {
    name: string;
    spec: ServerBuildSpec;
    rackId: string;
    facilityId: FacilityId;
    templateId: string | null;
    saveAsTemplate?: boolean;
    templateName?: string;
    buyMissingParts?: boolean;
  },
): ActionResult {
  const facility = state.facilities[params.facilityId];
  if (!facility || !facility.unlocked) {
    return { state, ok: false, errorCode: 'error.facilityLocked' };
  }

  const evalResult = evaluateServerBuild(params.spec);
  if (!evalResult.valid) {
    return { state, ok: false, errorCode: 'error.invalidBuild' };
  }

  const rack = state.racks.find(
    (r) => r.id === params.rackId && r.facilityId === params.facilityId,
  );
  if (!rack) {
    return { state, ok: false, errorCode: 'error.invalidRack' };
  }

  const requiredU = getServerRackUnits(params.spec);
  if (getRackUsedUnits(state, rack.id) + requiredU > rack.capacityU) {
    return { state, ok: false, errorCode: 'error.invalidRack' };
  }

  const parts = getSpecPartList(params.spec);
  const { missing, missingCostEur } = calculateMissingParts(params.spec, state.inventory);

  if (missing.length > 0 && !params.buyMissingParts) {
    return { state, ok: false, errorCode: 'error.insufficientInventory' };
  }

  if (missingCostEur > 0 && state.economy.balanceEur < missingCostEur) {
    return { state, ok: false, errorCode: 'error.insufficientFunds' };
  }

  // Validate all part IDs exist in catalog.
  for (const part of parts) {
    if (!getComponentById(part.componentId)) {
      return { state, ok: false, errorCode: 'error.invalidComponent' };
    }
  }

  const nextInventory = { ...state.inventory };
  for (const part of parts) {
    const owned = nextInventory[part.componentId] ?? 0;
    const remaining = owned - part.quantity;
    if (remaining > 0) {
      nextInventory[part.componentId] = remaining;
    } else {
      delete nextInventory[part.componentId];
    }
  }

  let nextTemplates = state.templates;
  let nextTemplateIdCounter = state.nextIds.template;
  let resolvedTemplateId = params.templateId;

  if (params.saveAsTemplate) {
    const tplId = `tpl_${nextTemplateIdCounter}`;
    const tplName = params.templateName?.trim() || params.name.trim() || `Plantilla ${nextTemplateIdCounter}`;
    const tpl = createServerTemplateRecord(tplId, tplName, params.spec, state.clock.day);
    nextTemplates = [...nextTemplates, tpl];
    nextTemplateIdCounter += 1;
    resolvedTemplateId = tplId;
  }

  const serverId = `srv_${state.nextIds.server}`;
  const serverName = params.name.trim() || `SRV-${String(state.nextIds.server).padStart(3, '0')}`;
  const server = createServerInstanceRecord({
    id: serverId,
    name: serverName,
    templateId: resolvedTemplateId,
    facilityId: params.facilityId,
    rackId: rack.id,
    spec: params.spec,
    stats: evalResult.stats,
    createdAtDay: state.clock.day,
  });

  let nextState: GameState = {
    ...state,
    inventory: nextInventory,
    templates: nextTemplates,
    servers: [...state.servers, server],
    racks: state.racks.map((r) =>
      r.id === rack.id ? { ...r, serverIds: [...r.serverIds, serverId] } : r,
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
    nextIds: {
      ...state.nextIds,
      server: state.nextIds.server + 1,
      template: nextTemplateIdCounter,
    },
    flags: {
      ...state.flags,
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

  // 5. Advance simulation clock; settle daily/monthly ledgers on day rollover
  const nextTickInDay = nextState.clock.tickInDay + 1;
  const nextTotalTicks = nextState.clock.totalTicks + 1;

  if (nextTickInDay >= SIM_CONSTANTS.TICKS_PER_DAY) {
    nextState = settleDailyContracts(nextState);
    nextState = stepRivalsDaily(nextState);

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
        templateId: null,
        saveAsTemplate: action.saveAsTemplate,
        templateName: action.templateName,
        buyMissingParts: action.buyMissingParts,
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
        templateId: tpl.id,
        buyMissingParts: action.buyMissingParts,
      });
    }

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

    case 'SELL_SERVER':
      return sellServer(state, action.serverId);

    case 'REPAIR_SERVER':
      return repairServer(state, action.serverId);

    case 'MAINTAIN_SERVER':
      return maintainServer(state, action.serverId);

    case 'ASSIGN_SERVER_WORKLOAD':
      return allocateServerWorkload(state, action.serverId, action.workload, action.projectId);

    case 'PLACE_OBJECT':
      return placeObject(
        state,
        action.facilityId,
        action.objectType,
        action.gridX,
        action.gridY,
        action.rotation,
      );

    case 'REMOVE_OBJECT':
      return removeObject(state, action.facilityId, action.itemId);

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

    case 'ACCEPT_CONTRACT':
      return acceptContract(state, action.offerId, action.modelId);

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
