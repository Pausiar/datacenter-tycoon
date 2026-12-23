import { getComponentById } from '@/data/components';
import { getFacilityDefById, getPlaceableById } from '@/data/facilities';
import { buildClusterGroups } from './cluster';
import { SIM_CONSTANTS } from './contracts';
import type { PhysicsEngine } from './contracts';
import { getActiveEventModifiers } from './events';
import { clamp, pushNotification, roundTo } from './notifications';
import { getResearchModifiers } from './research';
import { getFacilityWearReduction } from './staff';
import type {
  ActionResult,
  CoolingKind,
  FacilityId,
  FacilityTelemetry,
  GameState,
  PlaceableObjectType,
  ServerInstance,
} from './types';

export function calculateThrottleAndWear(
  temperatureC: number,
  thresholdBonusC: number = 0,
): {
  throttleFactor: number;
  wearRatePerTick: number;
} {
  const startC = SIM_CONSTANTS.THERMAL_THROTTLE_START_C + thresholdBonusC;
  const criticalC = SIM_CONSTANTS.THERMAL_THROTTLE_CRITICAL_C + thresholdBonusC;

  if (temperatureC <= startC) {
    return { throttleFactor: 1.0, wearRatePerTick: SIM_CONSTANTS.WEAR_RATE_NORMAL_PER_TICK };
  }

  if (temperatureC <= criticalC) {
    const span = criticalC - startC;
    const progress = (temperatureC - startC) / span;
    return {
      throttleFactor: roundTo(1.0 - progress * 0.35, 4),
      wearRatePerTick: SIM_CONSTANTS.WEAR_RATE_MILD_HOT_PER_TICK,
    };
  }

  return { throttleFactor: 0.5, wearRatePerTick: SIM_CONSTANTS.WEAR_RATE_CRITICAL_HOT_PER_TICK };
}

export function getFacilityUpsTotals(
  state: GameState,
  facilityId: FacilityId,
): { upsBackupKw: number; upsAutonomyHours: number } {
  const facility = state.facilities[facilityId];
  let upsBackupKw = 0;
  let upsEnergyKwh = 0;

  for (const item of facility.gridItems) {
    const def = getPlaceableById(item.objectType as PlaceableObjectType);
    if (!def || def.category !== 'power') continue;
    const capKw = def.upsCapacityKw ?? 0;
    const hours = def.upsAutonomyHours ?? 0;
    upsBackupKw += capKw;
    upsEnergyKwh += capKw * hours;
  }

  const upsAutonomyHours = upsBackupKw > 0 ? roundTo(upsEnergyKwh / upsBackupKw, 2) : 0;
  return {
    upsBackupKw: roundTo(upsBackupKw, 3),
    upsAutonomyHours,
  };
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

export function getServerCoolingKind(server: ServerInstance): CoolingKind {
  const cooling = getComponentById(server.spec.coolingId);
  return cooling?.coolingKind ?? 'air';
}

export function getFacilityCoolingProfile(
  state: GameState,
  facilityId: FacilityId,
): {
  liquidShare: number;
  immersionShare: number;
  cduCount: number;
  hdRackCount: number;
  coolingEffectivenessMult: number;
  pueRelief: number;
} {
  const facility = state.facilities[facilityId];
  const servers = state.servers.filter(
    (server) => server.facilityId === facilityId && server.status !== 'faulted',
  );
  let liquid = 0;
  let immersion = 0;
  for (const server of servers) {
    const kind = getServerCoolingKind(server);
    if (kind === 'liquid') liquid += 1;
    if (kind === 'immersion') immersion += 1;
  }
  const denom = Math.max(1, servers.length);
  const liquidShare = liquid / denom;
  const immersionShare = immersion / denom;

  let cduCount = 0;
  let hdRackCount = 0;
  for (const item of facility.gridItems) {
    if (item.objectType === 'cdu_cooling_unit') cduCount += 1;
    if (item.objectType === 'rack_48u_hd') hdRackCount += 1;
  }

  const coolingEffectivenessMult = roundTo(
    1 + 0.06 * liquidShare + 0.12 * immersionShare + 0.04 * cduCount,
    4,
  );
  const pueRelief = roundTo(0.01 * liquidShare + 0.025 * immersionShare + 0.015 * cduCount, 4);

  return {
    liquidShare: roundTo(liquidShare, 4),
    immersionShare: roundTo(immersionShare, 4),
    cduCount,
    hdRackCount,
    coolingEffectivenessMult,
    pueRelief,
  };
}

function inferenceUtilizationForServer(state: GameState, server: ServerInstance): number {
  const assignments = server.inferenceAssignments ?? [];
  if (assignments.length > 0) {
    let weighted = 0;
    let weightSum = 0;
    for (const assignment of assignments) {
      const model = state.models.find((m) => m.id === assignment.modelId);
      const util = clamp(model?.inferenceUtilization ?? 0.25, 0.2, 1.0);
      weighted += util * Math.max(0, assignment.weightPct);
      weightSum += Math.max(0, assignment.weightPct);
    }
    return weightSum > 0 ? clamp(weighted / weightSum, 0.2, 1.0) : 0.25;
  }
  const model = server.assignedProjectId
    ? state.models.find((m) => m.id === server.assignedProjectId)
    : undefined;
  return clamp(model?.inferenceUtilization ?? 0.25, 0.2, 1.0);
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
  const eventMods = getActiveEventModifiers(state);
  const researchMods = getResearchModifiers(state);
  const staffWearReduction = getFacilityWearReduction(state, facilityId);

  const groups = buildClusterGroups(state, facilityId);

  let itPowerWatts = 0;
  for (const group of groups) {
    if (group.activeCount <= 0) continue;
    let utilization = 0.15;
    if (group.workload === 'training') {
      utilization = 0.95;
    } else if (group.workload === 'inference') {
      const members = state.servers.filter(
        (server) =>
          server.facilityId === group.facilityId &&
          server.workload === 'inference' &&
          server.status !== 'faulted' &&
          (server.templateId ?? 'custom') === group.templateId &&
          server.assignedProjectId === group.assignedProjectId,
      );
      if (members.length > 0) {
        utilization =
          members.reduce((acc, server) => acc + inferenceUtilizationForServer(state, server), 0) /
          members.length;
      } else {
        const model = group.assignedProjectId
          ? state.models.find((m) => m.id === group.assignedProjectId)
          : undefined;
        utilization = clamp(model?.inferenceUtilization ?? 0.25, 0.2, 1.0);
      }
    }

    const scaledIdleWatts = group.totalIdleWatts * researchMods.idlePowerMult;
    const groupWatts =
      scaledIdleWatts + utilization * (group.totalLoadWatts - group.totalIdleWatts);
    itPowerWatts += groupWatts;
  }

  const itPowerKw = roundTo(itPowerWatts / 1000, 4);
  const hvacTotals = getFacilityHvacTotals(state, facilityId);
  const upsTotals = getFacilityUpsTotals(state, facilityId);
  const coolingProfile = getFacilityCoolingProfile(state, facilityId);
  const heatInputKw = itPowerKw;
  const eventHvacMult = eventMods.hvacCapacityMultByFacility[facilityId] ?? 1;
  const coolingCapacityKw = roundTo(
    hvacTotals.totalCoolingKw *
      researchMods.hvacCapacityMult *
      eventHvacMult *
      coolingProfile.coolingEffectivenessMult,
    3,
  );

  const hvacDutyCycle = clamp(heatInputKw / Math.max(0.1, coolingCapacityKw), 0.15, 1.0);
  const hvacPowerKw = roundTo(hvacTotals.installedPowerKw * hvacDutyCycle, 4);
  const overheadPowerKw = facDef.baseOverheadKw;
  const totalPowerKw = roundTo(itPowerKw + hvacPowerKw + overheadPowerKw, 4);

  const rawPue =
    itPowerKw > 0.05
      ? totalPowerKw / itPowerKw
      : facDef.basePue;
  const pue = roundTo(Math.max(1.1, rawPue + researchMods.pueBonus - coolingProfile.pueRelief), 3);

  const powerOutageActive = Boolean(eventMods.powerOutageByFacility[facilityId]);
  const eventPowerCapMult = eventMods.powerCapMultByFacility[facilityId] ?? 1;
  const effectiveMaxPowerKw = facility.maxPowerKw * eventPowerCapMult;
  const normalPowerCapFactor =
    totalPowerKw > facility.maxPowerKw
      ? roundTo(facility.maxPowerKw / Math.max(0.01, totalPowerKw), 4)
      : 1.0;

  let powerCapFactor = normalPowerCapFactor;
  let powerOverloaded = totalPowerKw > facility.maxPowerKw;

  if (powerOutageActive) {
    if (upsTotals.upsBackupKw > 0 && upsTotals.upsAutonomyHours > 0) {
      const upsCoverageRatio =
        totalPowerKw > 0 ? Math.min(1, upsTotals.upsBackupKw / totalPowerKw) : 1;
      powerCapFactor = roundTo(Math.min(normalPowerCapFactor, upsCoverageRatio), 4);
      powerOverloaded = upsTotals.upsBackupKw < totalPowerKw || totalPowerKw > facility.maxPowerKw;
    } else {
      powerCapFactor = 0;
      powerOverloaded = true;
    }
  } else if (eventPowerCapMult < 1) {
    powerOverloaded = totalPowerKw > effectiveMaxPowerKw;
    powerCapFactor = powerOverloaded
      ? roundTo(effectiveMaxPowerKw / Math.max(0.01, totalPowerKw), 4)
      : 1.0;
  }

  const effectiveAmbientTempC = facDef.ambientTempC + eventMods.heatwaveAmbientDeltaC;
  const excessHeatKw = Math.max(0, heatInputKw - 0.85 * coolingCapacityKw);
  const targetTemperatureC = roundTo(
    effectiveAmbientTempC +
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

  const baseThermal = calculateThrottleAndWear(
    temperatureC,
    researchMods.thermalThrottleThresholdBonusC,
  );
  const throttleFactor = roundTo(baseThermal.throttleFactor * eventMods.performanceMult, 4);
  const wearRatePerTick = roundTo(
    baseThermal.wearRatePerTick *
      eventMods.wearRateMult *
      researchMods.wearRateMult *
      (1 - staffWearReduction),
    5,
  );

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
    upsBackupKw: upsTotals.upsBackupKw,
    upsAutonomyHours: upsTotals.upsAutonomyHours,
    powerOutageActive,
    fiberUtilizationPct: prevTelemetry.fiberUtilizationPct ?? 0,
    fiberThrottled: prevTelemetry.fiberThrottled ?? false,
  };

  const newlyFaultedNames: string[] = [];
  const nextServers = state.servers.map((server) => {
    if (server.facilityId !== facilityId || server.status === 'faulted') {
      return server;
    }

    const workloadWearMult = server.workload === 'idle' ? SIM_CONSTANTS.WEAR_IDLE_MULTIPLIER : 1.0;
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
