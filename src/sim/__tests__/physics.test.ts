import { describe, expect, it } from 'vitest';
import {
  SIM_CONSTANTS,
  applyAction,
  createInitialGameState,
  physicsEngine,
} from '../index';
import type { ServerBuildSpec } from '../types';

const HIGH_LOAD_4U: ServerBuildSpec = {
  chassisId: 'chassis_rack_4u',
  motherboardId: 'mb_xserver_pro_4u',
  cpuId: 'cpu_xeonix_9480',
  cpuCount: 2,
  ramId: 'ram_hyperbit_256_ecc',
  ramCount: 2,
  gpuId: 'gpu_compucore_a700',
  gpuCount: 4,
  storageId: 'ssd_flashvolt_8tb_pro',
  storageCount: 1,
  psuId: 'psu_voltcore_2000_red',
  psuCount: 2,
  coolingId: 'cool_cryoflow_liquid',
  networkId: 'nic_netpulse_10g',
};

describe('PhysicsEngine (power, PUE, temperature, throttling, wear)', () => {
  it('computes exact thermal throttling thresholds and slower v0.3 wear rates', () => {
    expect(physicsEngine.calculateThrottleAndWear(24)).toEqual({
      throttleFactor: 1,
      wearRatePerTick: SIM_CONSTANTS.WEAR_RATE_NORMAL_PER_TICK,
    });
    expect(physicsEngine.calculateThrottleAndWear(28)).toEqual({
      throttleFactor: 1,
      wearRatePerTick: SIM_CONSTANTS.WEAR_RATE_NORMAL_PER_TICK,
    });

    const mild = physicsEngine.calculateThrottleAndWear(33);
    expect(mild.throttleFactor).toBeCloseTo(0.825, 3);
    expect(mild.wearRatePerTick).toBe(SIM_CONSTANTS.WEAR_RATE_MILD_HOT_PER_TICK);

    const critical = physicsEngine.calculateThrottleAndWear(42);
    expect(critical.throttleFactor).toBe(0.5);
    expect(critical.wearRatePerTick).toBe(SIM_CONSTANTS.WEAR_RATE_CRITICAL_HOT_PER_TICK);
  });

  it('applies reduced idle wear multiplier to idle servers', () => {
    let state = createInitialGameState({ seed: 58 });
    state = {
      ...state,
      economy: { ...state.economy, balanceEur: 50000 },
      research: { ...state.research, unlockedNodeIds: ['hw_rack_architecture'] },
    };
    state = applyAction(state, {
      type: 'ASSEMBLE_SERVER',
      name: 'IDLE-1',
      spec: HIGH_LOAD_4U,
      rackId: 'rack_1',
      facilityId: 'garage',
      buyMissingParts: true,
    }).state;
    const step = physicsEngine.stepFacilityPhysics(state, 'garage');
    expect(step.state.servers[0].workload).toBe('idle');
    expect(step.state.servers[0].wear).toBeCloseTo(
      step.telemetry.wearRatePerTick * SIM_CONSTANTS.WEAR_IDLE_MULTIPLIER,
      4,
    );
  });

  it('respects PUE floor of 1.10 and converges room temperature under heat load', () => {
    let state = createInitialGameState({ seed: 55 });
    state = {
      ...state,
      economy: { ...state.economy, balanceEur: 50000 },
      research: { ...state.research, unlockedNodeIds: ['hw_rack_architecture'] },
    };

    // Place a Rack 12U and build a hot 4U server in Garage (passive cooling is only 2.5 kW)
    state = applyAction(state, {
      type: 'PLACE_OBJECT',
      facilityId: 'garage',
      objectType: 'rack_12u',
      gridX: 0,
      gridY: 0,
    }).state;

    const rack12u = state.racks.find((r) => r.objectType === 'rack_12u')!;
    const asm = applyAction(state, {
      type: 'ASSEMBLE_SERVER',
      name: 'HOT-4U',
      spec: HIGH_LOAD_4U,
      rackId: rack12u.id,
      facilityId: 'garage',
      buyMissingParts: true,
    });
    expect(asm.ok).toBe(true);
    state = asm.state;

    // Force server into training workload to generate ~2.6kW heat
    state = {
      ...state,
      servers: state.servers.map((s) => ({ ...s, workload: 'training' as const })),
    };

    const startTemp = state.facilities.garage.telemetry.temperatureC;
    for (let i = 0; i < 20; i++) {
      state = physicsEngine.stepFacilityPhysics(state, 'garage').state;
    }

    const telemetry = state.facilities.garage.telemetry;
    expect(telemetry.itPowerKw).toBeGreaterThan(2.0);
    expect(telemetry.pue).toBeGreaterThanOrEqual(1.1);
    expect(telemetry.temperatureC).toBeGreaterThan(startTemp);
    expect(telemetry.temperatureC).toBeLessThanOrEqual(telemetry.targetTemperatureC + 0.01);
  });

  it('clamps powerCapFactor when facility exceeds contracted kW and emits overload alert', () => {
    let state = createInitialGameState({ seed: 56 });
    state = {
      ...state,
      economy: { ...state.economy, balanceEur: 50000 },
      research: { ...state.research, unlockedNodeIds: ['hw_rack_architecture'] },
      facilities: {
        ...state.facilities,
        garage: {
          ...state.facilities.garage,
          maxPowerKw: 1.5, // artificially low power limit
        },
      },
    };
    state = applyAction(state, {
      type: 'ASSEMBLE_SERVER',
      name: 'PWR-1',
      spec: HIGH_LOAD_4U,
      rackId: 'rack_1',
      facilityId: 'garage',
      buyMissingParts: true,
    }).state;
    state = {
      ...state,
      servers: state.servers.map((s) => ({ ...s, workload: 'training' as const })),
    };

    const { telemetry, state: next } = physicsEngine.stepFacilityPhysics(state, 'garage');
    expect(telemetry.powerOverloaded).toBe(true);
    expect(telemetry.powerCapFactor).toBeLessThan(1);
    expect(next.servers[0].status).toBe('throttled');
    expect(next.notifications.some((n) => n.code === 'notif.powerOverload')).toBe(true);
  });

  it('faults servers at wear 100 and supports repair and preventive maintenance', () => {
    let state = createInitialGameState({ seed: 57 });
    state = {
      ...state,
      economy: { ...state.economy, balanceEur: 50000 },
      research: { ...state.research, unlockedNodeIds: ['hw_rack_architecture'] },
    };
    state = applyAction(state, {
      type: 'ASSEMBLE_SERVER',
      name: 'WEAR-1',
      spec: HIGH_LOAD_4U,
      rackId: 'rack_1',
      facilityId: 'garage',
      buyMissingParts: true,
    }).state;
    state = {
      ...state,
      servers: state.servers.map((s) => ({
        ...s,
        workload: 'training' as const,
        wear: 99.999,
      })),
    };

    state = physicsEngine.stepFacilityPhysics(state, 'garage').state;
    expect(state.servers[0].status).toBe('faulted');
    expect(state.servers[0].wear).toBe(100);
    expect(state.notifications.some((n) => n.code === 'notif.serverFaulted')).toBe(true);

    const buildCost = state.servers[0].stats.buildCostEur;
    const cashBeforeRepair = state.economy.balanceEur;
    const repaired = applyAction(state, { type: 'REPAIR_SERVER', serverId: state.servers[0].id });
    expect(repaired.ok).toBe(true);
    expect(repaired.state.servers[0].status).toBe('ok');
    expect(repaired.state.servers[0].wear).toBe(0);
    expect(repaired.state.economy.balanceEur).toBeCloseTo(cashBeforeRepair - buildCost * 0.12, 2);

    // Preventive maintenance reduces wear by up to 60 and costs 5%
    let wornState = {
      ...repaired.state,
      servers: repaired.state.servers.map((s) => ({ ...s, wear: 75 })),
    };
    const cashBeforeMaint = wornState.economy.balanceEur;
    const maint = applyAction(wornState, { type: 'MAINTAIN_SERVER', serverId: wornState.servers[0].id });
    expect(maint.ok).toBe(true);
    expect(maint.state.servers[0].wear).toBe(15);
    expect(maint.state.economy.balanceEur).toBeCloseTo(cashBeforeMaint - buildCost * 0.05, 2);
  });
});
