import { getFacilityDefById, getPlaceableById } from '@/data/facilities';
import { buildClusterGroups } from './cluster';
import { SIM_CONSTANTS } from './contracts';
import type { PhysicsEngine } from './contracts';
import { clamp, pushNotification, roundTo } from './notifications';
import type {
  ActionResult,
  FacilityId,
  FacilityTelemetry,
  GameState,
  PlaceableObjectType,
} from './types';

export function calculateThrottleAndWear(temperatureC: number): {
  throttleFactor: number;
  wearRatePerTick: number;
} {
  if (temperatureC <= SIM_CONSTANTS.THERMAL_THROTTLE_START_C) {
    return { throttleFactor: 1.0, wearRatePerTick: 0.004 };
  }

  if (temperatureC <= SIM_CONSTANTS.THERMAL_THROTTLE_CRITICAL_C) {
    const span =
      SIM_CONSTANTS.THERMAL_THROTTLE_CRITICAL_C - SIM_CONSTANTS.THERMAL_THROTTLE_START_C;
    const progress = (temperatureC - SIM_CONSTANTS.THERMAL_THROTTLE_START_C) / span;
    return {
      throttleFactor: roundTo(1.0 - progress * 0.35, 4),
      wearRatePerTick: 0.015,
    };
  }

  return { throttleFactor: 0.5, wearRatePerTick: 0.05 };
}

export function getFacilityHvacTotals(
  state: GameState,
  facilityId: FacilityId,
): { installedCoolingKw: number; installedPowerKw: number; totalCoolingKw: number } {
  const facDef = getFacilityDefById(facilityId);
  const facility = state.facilities[facilityId];

  let installedCoolingKw = 0;
  let installedPowerKw = 0;

  for (const item of facility.gridItems) {
    const def = getPlaceableById(item.objectType as PlaceableObjectType);
    if (!def || def.category !== 'cooling') continue;
    installedCoolingKw += def.coolingCapacityKw ?? 0;
    installedPowerKw += def.powerDrawKw ?? 0;
  }

  return {
    installedCoolingKw: roundTo(installedCoolingKw, 3),
    installedPowerKw: roundTo(installedPowerKw, 3),
    totalCoolingKw: roundTo(facDef.passiveCoolingKw + installedCoolingKw, 3),
  };
}

export function getRepairCostEur(buildCostEur: number): number {
  return roundTo(buildCostEur * SIM_CONSTANTS.REPAIR_COST_RATIO, 2);
}

export function getMaintenanceCostEur(buildCostEur: number): number {
  return roundTo(buildCostEur * SIM_CONSTANTS.PREVENTIVE_MAINTENANCE_COST_RATIO, 2);
}

export function stepFacilityPhysics(
  state: GameState,
  facilityId: FacilityId,
): { telemetry: FacilityTelemetry; state: GameState } {
  const facility = state.facilities[facilityId];
  const facDef = getFacilityDefById(facilityId);
  const prevTelemetry = facility.telemetry;

  const groups = buildClusterGroups(state, facilityId);

  let itPowerWatts = 0;
  for (const group of groups) {
    if (group.activeCount <= 0) continue;
    let utilization = 0.15;
    if (group.workload === 'training') {
      utilization = 0.95;
    } else if (group.workload === 'inference') {
      const model = group.assignedProjectId
        ? state.models.find((m) => m.id === group.assignedProjectId)
        : undefined;
      utilization = clamp(model?.inferenceUtilization ?? 0.25, 0.2, 1.0);
    }

    const groupWatts =
      group.totalIdleWatts + utilization * (group.totalLoadWatts - group.totalIdleWatts);
    itPowerWatts += groupWatts;
  }

  const itPowerKw = roundTo(itPowerWatts / 1000, 4);
  const hvacTotals = getFacilityHvacTotals(state, facilityId);
  const heatInputKw = itPowerKw;
  const coolingCapacityKw = hvacTotals.totalCoolingKw;

  const hvacDutyCycle = clamp(heatInputKw / Math.max(0.1, coolingCapacityKw), 0.15, 1.0);
  const hvacPowerKw = roundTo(hvacTotals.installedPowerKw * hvacDutyCycle, 4);
  const overheadPowerKw = facDef.baseOverheadKw;
  const totalPowerKw = roundTo(itPowerKw + hvacPowerKw + overheadPowerKw, 4);

  const pue =
    itPowerKw > 0.05
      ? roundTo(Math.max(1.1, totalPowerKw / itPowerKw), 3)
      : facDef.basePue;

  const powerOverloaded = totalPowerKw > facility.maxPowerKw;
  const powerCapFactor = powerOverloaded
    ? roundTo(facility.maxPowerKw / Math.max(0.01, totalPowerKw), 4)
    : 1.0;

  const excessHeatKw = Math.max(0, heatInputKw - 0.85 * coolingCapacityKw);
  const targetTemperatureC = roundTo(
    facDef.ambientTempC +
      3 * (heatInputKw / Math.max(1, coolingCapacityKw)) +
      excessHeatKw * 3.5,
    3,
  );

  const temperatureC = roundTo(
    prevTelemetry.temperatureC +
      SIM_CONSTANTS.THERMAL_CONVERGENCE_ALPHA *
        (targetTemperatureC - prevTelemetry.temperatureC),
    3,
  );

  const { throttleFactor, wearRatePerTick } = calculateThrottleAndWear(temperatureC);

  const telemetry: FacilityTelemetry = {
    itPowerKw,
    hvacPowerKw,
    overheadPowerKw,
    totalPowerKw,
    pue,
    heatInputKw,
    coolingCapacityKw,
    hvacDutyCycle: roundTo(hvacDutyCycle, 4),
    temperatureC,
    targetTemperatureC,
    throttleFactor,
    powerCapFactor,
    powerOverloaded,
    wearRatePerTick,
    upsBackupKw: prevTelemetry.upsBackupKw ?? 0,
    upsAutonomyHours: prevTelemetry.upsAutonomyHours ?? 0,
    powerOutageActive: prevTelemetry.powerOutageActive ?? false,
  };

  const newlyFaultedNames: string[] = [];
  const nextServers = state.servers.map((server) => {
    if (server.facilityId !== facilityId || server.status === 'faulted') {
      return server;
    }

    const workloadWearMult = server.workload === 'idle' ? 0.35 : 1.0;
    const nextWear = Math.min(100, roundTo(server.wear + wearRatePerTick * workloadWearMult, 4));

    if (nextWear >= 100) {
      newlyFaultedNames.push(server.name);
      return {
        ...server,
        wear: 100,
        status: 'faulted' as const,
      };
    }

    const nextStatus =
      throttleFactor < 1.0 || powerOverloaded ? ('throttled' as const) : ('ok' as const);

    return {
      ...server,
      wear: nextWear,
      status: nextStatus,
    };
  });

  let nextState: GameState = {
    ...state,
    facilities: {
      ...state.facilities,
      [facilityId]: {
        ...facility,
        telemetry,
      },
    },
    servers: nextServers,
  };

  if (powerOverloaded && !prevTelemetry.powerOverloaded) {
    nextState = pushNotification(nextState, {
      severity: 'warning',
      type: 'power',
      code: 'notif.powerOverload',
      params: { facility: facilityId },
    });
  }

  const crossedMildThrottle =
    temperatureC > SIM_CONSTANTS.THERMAL_THROTTLE_START_C &&
    prevTelemetry.temperatureC <= SIM_CONSTANTS.THERMAL_THROTTLE_START_C;
  const crossedCriticalThrottle =
    temperatureC > SIM_CONSTANTS.THERMAL_THROTTLE_CRITICAL_C &&
    prevTelemetry.temperatureC <= SIM_CONSTANTS.THERMAL_THROTTLE_CRITICAL_C;

  if (crossedMildThrottle || crossedCriticalThrottle) {
    nextState = pushNotification(nextState, {
      severity: crossedCriticalThrottle ? 'danger' : 'warning',
      type: 'thermal',
      code: 'notif.thermalThrottle',
      params: { facility: facilityId, temp: Math.round(temperatureC) },
    });
  }

  for (const name of newlyFaultedNames) {
    nextState = pushNotification(nextState, {
      severity: 'danger',
      type: 'hardware',
      code: 'notif.serverFaulted',
      params: { name },
    });
  }

  return { telemetry, state: nextState };
}

export function repairServer(state: GameState, serverId: string): ActionResult {
  const server = state.servers.find((s) => s.id === serverId);
  if (!server) {
    return { state, ok: false, errorCode: 'error.invalidComponent' };
  }

  const costEur = getRepairCostEur(server.stats.buildCostEur);
  if (state.economy.balanceEur < costEur) {
    return { state, ok: false, errorCode: 'error.insufficientFunds' };
  }

  const nextState: GameState = {
    ...state,
    servers: state.servers.map((s) =>
      s.id === serverId ? { ...s, wear: 0, status: 'ok' as const } : s,
    ),
    economy: {
      ...state.economy,
      balanceEur: roundTo(state.economy.balanceEur - costEur, 2),
      dayAccumulator: {
        ...state.economy.dayAccumulator,
        maintenanceCostEur: roundTo(state.economy.dayAccumulator.maintenanceCostEur + costEur, 2),
      },
      lifetimeExpensesEur: roundTo(state.economy.lifetimeExpensesEur + costEur, 2),
    },
  };

  return { state: nextState, ok: true };
}

export function maintainServer(state: GameState, serverId: string): ActionResult {
  const server = state.servers.find((s) => s.id === serverId);
  if (!server) {
    return { state, ok: false, errorCode: 'error.invalidComponent' };
  }

  const costEur = getMaintenanceCostEur(server.stats.buildCostEur);
  if (state.economy.balanceEur < costEur) {
    return { state, ok: false, errorCode: 'error.insufficientFunds' };
  }

  const nextState: GameState = {
    ...state,
    servers: state.servers.map((s) =>
      s.id === serverId
        ? {
            ...s,
            wear: Math.max(0, roundTo(s.wear - 60, 2)),
            status: s.status === 'faulted' ? 'faulted' : 'ok',
          }
        : s,
    ),
    economy: {
      ...state.economy,
      balanceEur: roundTo(state.economy.balanceEur - costEur, 2),
      dayAccumulator: {
        ...state.economy.dayAccumulator,
        maintenanceCostEur: roundTo(state.economy.dayAccumulator.maintenanceCostEur + costEur, 2),
      },
      lifetimeExpensesEur: roundTo(state.economy.lifetimeExpensesEur + costEur, 2),
    },
  };

  return { state: nextState, ok: true };
}

export const physicsEngine: PhysicsEngine = {
  stepFacilityPhysics,
  calculateThrottleAndWear,
};
