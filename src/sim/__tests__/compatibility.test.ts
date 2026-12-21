import { describe, expect, it } from 'vitest';
import {
  applyAction,
  calculateBuildCost,
  compatibilityEngine,
  computeServerStats,
  createInitialGameState,
} from '../index';
import type { ServerBuildSpec } from '../types';

const VALID_TOWER_BUILD: ServerBuildSpec = {
  chassisId: 'chassis_tower_dev',
  motherboardId: 'mb_xserver_m100',
  cpuId: 'cpu_vertex_7600',
  cpuCount: 1,
  ramId: 'ram_hyperbit_64',
  ramCount: 2,
  gpuId: 'gpu_vorta_4080',
  gpuCount: 2,
  storageId: 'ssd_flashvolt_2tb',
  storageCount: 1,
  psuId: 'psu_voltcore_1600',
  psuCount: 1,
  coolingId: 'cool_cryoflow_high',
  networkId: null,
};

const VALID_4U_BUILD: ServerBuildSpec = {
  chassisId: 'chassis_rack_4u',
  motherboardId: 'mb_xserver_pro_4u',
  cpuId: 'cpu_xeonix_9480',
  cpuCount: 2,
  ramId: 'ram_hyperbit_256_ecc',
  ramCount: 4,
  gpuId: 'gpu_compucore_a700',
  gpuCount: 4,
  storageId: 'ssd_flashvolt_8tb_pro',
  storageCount: 2,
  psuId: 'psu_voltcore_2000_red',
  psuCount: 2,
  coolingId: 'cool_cryoflow_liquid',
  networkId: 'nic_netpulse_100g',
};

describe('CompatibilityEngine (9-slot validation)', () => {
  it('validates a balanced starter tower build and reads VRAM strictly from GPUs', () => {
    const result = compatibilityEngine.evaluateServerBuild(VALID_TOWER_BUILD);

    expect(result.valid).toBe(true);
    expect(result.issues.filter((i) => i.severity === 'error')).toHaveLength(0);
    // 2x RTX 4080 (16GB VRAM, 80 TFLOPS) + 1x Vertex 7600 (6 TFLOPS)
    expect(result.stats.vramGb).toBe(32);
    expect(result.stats.computeTflops).toBe(166);
    expect(result.stats.ramGb).toBe(128);
    expect(result.stats.storageTb).toBe(2);
    expect(result.stats.networkGbps).toBe(1); // integrated NIC on M100
    expect(result.stats.buildCostEur).toBe(calculateBuildCost(VALID_TOWER_BUILD));
    expect(result.stats.psuHeadroomRatio).toBeGreaterThanOrEqual(1.15);
  });

  it('validates a high-density 4U build with dedicated 100GbE NIC and dual PSUs', () => {
    const result = compatibilityEngine.evaluateServerBuild(VALID_4U_BUILD);

    expect(result.valid).toBe(true);
    expect(result.stats.vramGb).toBe(192); // 4 * 48GB
    expect(result.stats.computeTflops).toBe(1732); // 2*26 + 4*420
    expect(result.stats.networkGbps).toBe(100);
    expect(result.stats.rackUnits).toBe(4);
  });

  it('rejects incompatible form factor, CPU socket, and RAM memory type', () => {
    const bad: ServerBuildSpec = {
      ...VALID_TOWER_BUILD,
      motherboardId: 'mb_xserver_b760', // RACK_2U does not fit TOWER chassis
      cpuId: 'cpu_vertex_7600', // AMX5 != SP6
      ramId: 'ram_hyperbit_64', // DDR5 != DDR5_ECC
    };

    const result = compatibilityEngine.evaluateServerBuild(bad);
    const codes = result.issues.map((i) => i.code);

    expect(result.valid).toBe(false);
    expect(codes).toContain('compat.formFactorMismatch');
    expect(codes).toContain('compat.socketMismatch');
    expect(codes).toContain('compat.memoryTypeMismatch');
  });

  it('enforces slot/bay limits for CPU, RAM, GPU, storage, and PSU', () => {
    const overstuffed: ServerBuildSpec = {
      ...VALID_TOWER_BUILD,
      cpuCount: 2, // M100 has 1 socket
      ramCount: 6, // M100 has 4 slots
      gpuCount: 3, // M100 & Tower allow max 2
      storageCount: 5, // Tower has 3 bays
      psuCount: 2, // Tower has 1 PSU bay
    };

    const codes = compatibilityEngine.evaluateServerBuild(overstuffed).issues.map((i) => i.code);
    expect(codes).toContain('compat.cpuCountExceeded');
    expect(codes).toContain('compat.ramCountExceeded');
    expect(codes).toContain('compat.gpuCountExceeded');
    expect(codes).toContain('compat.storageCountExceeded');
    expect(codes).toContain('compat.psuCountExceeded');
  });

  it('warns when no GPU is installed and sets VRAM to 0', () => {
    const noGpu: ServerBuildSpec = {
      ...VALID_TOWER_BUILD,
      gpuId: null,
      gpuCount: 0,
    };

    const result = compatibilityEngine.evaluateServerBuild(noGpu);
    expect(result.valid).toBe(true);
    expect(result.stats.vramGb).toBe(0);
    expect(result.issues.some((i) => i.code === 'compat.gpuMissingWarning' && i.severity === 'warning')).toBe(true);
  });

  it('distinguishes PSU insufficient (error) from tight <15% margin (warning)', () => {
    // 2x RTX 4080 build loadWatts = 0+65+105+24+600+7+65 = 866W
    const tightPsu: ServerBuildSpec = {
      ...VALID_TOWER_BUILD,
      coolingId: 'cool_cryoflow_air', // loadWatts = 826W -> 850W PSU is >826W but <949.9W (<15%)
      psuId: 'psu_voltcore_850',
      psuCount: 1,
    };
    const tightResult = compatibilityEngine.evaluateServerBuild(tightPsu);
    expect(tightResult.valid).toBe(true);
    expect(tightResult.issues.some((i) => i.code === 'compat.psuTightMargin' && i.severity === 'warning')).toBe(true);

    // 2x RTX 9090 loadWatts exceeds 850W -> error
    const insufficientPsu: ServerBuildSpec = {
      ...VALID_TOWER_BUILD,
      gpuId: 'gpu_vorta_9090',
      gpuCount: 2,
      psuId: 'psu_voltcore_850',
      psuCount: 1,
    };
    const insuffResult = compatibilityEngine.evaluateServerBuild(insufficientPsu);
    expect(insuffResult.valid).toBe(false);
    expect(insuffResult.issues.some((i) => i.code === 'compat.psuInsufficient' && i.severity === 'error')).toBe(true);
  });

  it('flags high load temperature (>80°C warning) and insufficient cooling (>95°C error)', () => {
    const stats = computeServerStats({
      ...VALID_TOWER_BUILD,
      gpuId: 'gpu_vorta_9090',
      gpuCount: 2,
      coolingId: 'cool_cryoflow_air', // 750W cooling for ~1126W load -> >100°C
      psuId: 'psu_voltcore_1600',
    });
    expect(stats.estimatedLoadTempC).toBeGreaterThan(95);

    const hotResult = compatibilityEngine.evaluateServerBuild({
      ...VALID_TOWER_BUILD,
      gpuId: 'gpu_vorta_9090',
      gpuCount: 2,
      coolingId: 'cool_cryoflow_air',
      psuId: 'psu_voltcore_1600',
    });
    expect(hotResult.valid).toBe(false);
    expect(hotResult.issues.some((i) => i.code === 'compat.coolingInsufficient')).toBe(true);

    // Mildly hot build: 826W / 750W -> 24 + 1.101*52 = ~81.3°C (>80°C warning, <=95°C)
    const warmResult = compatibilityEngine.evaluateServerBuild({
      ...VALID_TOWER_BUILD,
      coolingId: 'cool_cryoflow_air',
      psuId: 'psu_voltcore_1600',
    });
    expect(warmResult.valid).toBe(true);
    expect(warmResult.issues.some((i) => i.code === 'compat.coolingHighTemp' && i.severity === 'warning')).toBe(true);
  });

  it('creates templates and duplicates servers cleanly via engine actions', () => {
    let state = createInitialGameState({ seed: 101 });

    // Assemble directly with buyMissingParts + saveAsTemplate
    const res1 = applyAction(state, {
      type: 'ASSEMBLE_SERVER',
      name: 'DEV-01',
      spec: VALID_TOWER_BUILD,
      rackId: 'rack_1',
      facilityId: 'garage',
      saveAsTemplate: true,
      templateName: 'Starter Tower',
      buyMissingParts: true,
    });
    expect(res1.ok).toBe(true);
    state = res1.state;
    expect(state.servers).toHaveLength(1);
    expect(state.templates).toHaveLength(1);
    expect(state.flags.firstServerBuilt).toBe(true);

    // Duplicate from template into same 4U workbench (2nd tower fits!)
    const res2 = applyAction(state, {
      type: 'DUPLICATE_FROM_TEMPLATE',
      templateId: state.templates[0].id,
      rackId: 'rack_1',
      facilityId: 'garage',
      buyMissingParts: true,
    });
    expect(res2.ok).toBe(true);
    state = res2.state;
    expect(state.servers).toHaveLength(2);
    expect(state.racks[0].serverIds).toHaveLength(2);

    // Third tower should NOT fit in 4U workbench
    const res3 = applyAction(state, {
      type: 'DUPLICATE_FROM_TEMPLATE',
      templateId: state.templates[0].id,
      rackId: 'rack_1',
      facilityId: 'garage',
      buyMissingParts: true,
    });
    expect(res3.ok).toBe(false);
    expect(res3.errorCode).toBe('error.invalidRack');
  });
});
