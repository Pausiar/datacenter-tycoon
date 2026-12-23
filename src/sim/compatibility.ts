import { getComponentById } from '@/data/components';
import { SIM_CONSTANTS } from './contracts';
import type { CompatibilityEngine } from './contracts';
import { roundTo } from './notifications';
import type {
  CompatibilityIssue,
  CompatibilityResult,
  HardwareComponent,
  ServerBuildSpec,
  ServerComputedStats,
  ServerInstance,
  ServerTemplate,
} from './types';

export interface SpecPartEntry {
  componentId: string;
  quantity: number;
}

function safeCount(count: number): number {
  if (!Number.isFinite(count) || count < 0) return 0;
  return Math.floor(count);
}

function resolveComponent(
  id: string | null | undefined,
  expectedSlot: HardwareComponent['slot'],
): HardwareComponent | undefined {
  const comp = getComponentById(id);
  if (!comp || comp.slot !== expectedSlot) return undefined;
  return comp;
}

export function getSpecPartList(spec: ServerBuildSpec): SpecPartEntry[] {
  const entries: SpecPartEntry[] = [];
  const push = (id: string | null, qty: number) => {
    const count = safeCount(qty);
    if (id && count > 0) {
      entries.push({ componentId: id, quantity: count });
    }
  };

  push(spec.chassisId, 1);
  push(spec.motherboardId, 1);
  push(spec.cpuId, spec.cpuCount);
  push(spec.ramId, spec.ramCount);
  push(spec.gpuId, spec.gpuCount);
  push(spec.storageId, spec.storageCount);
  push(spec.psuId, spec.psuCount);
  push(spec.coolingId, 1);
  push(spec.networkId, 1);

  return entries;
}

export function calculateBuildCost(spec: ServerBuildSpec): number {
  let total = 0;
  for (const entry of getSpecPartList(spec)) {
    const comp = getComponentById(entry.componentId);
    if (comp) {
      total += comp.priceEur * entry.quantity;
    }
  }
  return roundTo(total, 2);
}

export function calculateMissingParts(
  spec: ServerBuildSpec,
  inventory: Record<string, number>,
): { missing: SpecPartEntry[]; missingCostEur: number } {
  const missing: SpecPartEntry[] = [];
  let missingCostEur = 0;

  for (const entry of getSpecPartList(spec)) {
    const owned = Math.max(0, Math.floor(inventory[entry.componentId] ?? 0));
    const deficit = Math.max(0, entry.quantity - owned);
    if (deficit > 0) {
      const comp = getComponentById(entry.componentId);
      missing.push({ componentId: entry.componentId, quantity: deficit });
      if (comp) {
        missingCostEur += comp.priceEur * deficit;
      }
    }
  }

  return { missing, missingCostEur: roundTo(missingCostEur, 2) };
}

export function computeServerStats(spec: ServerBuildSpec): ServerComputedStats {
  const chassis = resolveComponent(spec.chassisId, 'chassis');
  const motherboard = resolveComponent(spec.motherboardId, 'motherboard');
  const cpu = resolveComponent(spec.cpuId, 'cpu');
  const ram = resolveComponent(spec.ramId, 'ram');
  const gpu = resolveComponent(spec.gpuId, 'gpu');
  const storage = resolveComponent(spec.storageId, 'storage');
  const psu = resolveComponent(spec.psuId, 'psu');
  const cooling = resolveComponent(spec.coolingId, 'cooling');
  const network = resolveComponent(spec.networkId, 'network');

  const cpuCount = cpu ? safeCount(spec.cpuCount) : 0;
  const ramCount = ram ? safeCount(spec.ramCount) : 0;
  const gpuCount = gpu ? safeCount(spec.gpuCount) : 0;
  const storageCount = storage ? safeCount(spec.storageCount) : 0;
  const psuCount = psu ? safeCount(spec.psuCount) : 0;

  const idleWatts =
    (chassis?.idleWatts ?? 0) +
    (motherboard?.idleWatts ?? 0) +
    (cpu?.idleWatts ?? 0) * cpuCount +
    (ram?.idleWatts ?? 0) * ramCount +
    (gpu?.idleWatts ?? 0) * gpuCount +
    (storage?.idleWatts ?? 0) * storageCount +
    (cooling?.idleWatts ?? 0) +
    (network?.idleWatts ?? 0);

  const loadWatts =
    (chassis?.loadWatts ?? 0) +
    (motherboard?.loadWatts ?? 0) +
    (cpu?.loadWatts ?? 0) * cpuCount +
    (ram?.loadWatts ?? 0) * ramCount +
    (gpu?.loadWatts ?? 0) * gpuCount +
    (storage?.loadWatts ?? 0) * storageCount +
    (cooling?.loadWatts ?? 0) +
    (network?.loadWatts ?? 0);

  const totalPsuWatts = (psu?.psuCapacityWatts ?? 0) * psuCount;
  const psuHeadroomRatio =
    loadWatts > 0 ? roundTo(totalPsuWatts / loadWatts, 3) : totalPsuWatts > 0 ? 99 : 0;

  const coolingCapacityWatts = cooling?.coolingCapacityWatts ?? 0;
  const estimatedLoadTempC =
    coolingCapacityWatts > 0
      ? roundTo(
          SIM_CONSTANTS.COOLING_NOMINAL_AMBIENT_C +
            (loadWatts / coolingCapacityWatts) * SIM_CONSTANTS.COOLING_HEAT_DELTA_MULTIPLIER,
          1,
        )
      : loadWatts > 0
        ? 120
        : SIM_CONSTANTS.COOLING_NOMINAL_AMBIENT_C;

  const coolingHeadroomWatts = roundTo(coolingCapacityWatts - loadWatts, 1);

  const computeTflops = roundTo(
    (cpu?.tflopsFp16 ?? 0) * cpuCount + (gpu?.tflopsFp16 ?? 0) * gpuCount,
    1,
  );
  // VRAM is strictly a GPU attribute.
  const vramGb = (gpu?.vramGb ?? 0) * gpuCount;
  const ramGb = (ram?.ramGb ?? 0) * ramCount;
  const storageTb = roundTo((storage?.storageTb ?? 0) * storageCount, 2);
  const storageReadGbps = storage && storageCount > 0 ? (storage.readSpeedGbps ?? 0) : 0;
  const networkGbps = network
    ? (network.bandwidthGbps ?? motherboard?.integratedNicGbps ?? 1)
    : (motherboard?.integratedNicGbps ?? 1);

  const buildCostEur = calculateBuildCost(spec);
  const rackUnits = chassis?.rackUnits ?? 0;

  return {
    computeTflops,
    vramGb,
    ramGb,
    storageTb,
    storageReadGbps,
    networkGbps,
    idleWatts: roundTo(idleWatts, 1),
    loadWatts: roundTo(loadWatts, 1),
    estimatedLoadTempC,
    coolingHeadroomWatts,
    psuHeadroomRatio,
    buildCostEur,
    rackUnits,
  };
}

export function evaluateServerBuild(spec: ServerBuildSpec): CompatibilityResult {
  const issues: CompatibilityIssue[] = [];

  const chassis = resolveComponent(spec.chassisId, 'chassis');
  const motherboard = resolveComponent(spec.motherboardId, 'motherboard');
  const cpu = resolveComponent(spec.cpuId, 'cpu');
  const ram = resolveComponent(spec.ramId, 'ram');
  const gpu = resolveComponent(spec.gpuId, 'gpu');
  const storage = resolveComponent(spec.storageId, 'storage');
  const psu = resolveComponent(spec.psuId, 'psu');
  const cooling = resolveComponent(spec.coolingId, 'cooling');
  const network = spec.networkId ? resolveComponent(spec.networkId, 'network') : undefined;

  const cpuCount = safeCount(spec.cpuCount);
  const ramCount = safeCount(spec.ramCount);
  const gpuCount = safeCount(spec.gpuCount);
  const storageCount = safeCount(spec.storageCount);
  const psuCount = safeCount(spec.psuCount);

  // 1. Chassis
  if (!chassis) {
    issues.push({
      code: 'compat.chassisRequired',
      severity: 'error',
      slot: 'chassis',
    });
  }

  // 2. Motherboard
  if (!motherboard) {
    issues.push({
      code: 'compat.motherboardRequired',
      severity: 'error',
      slot: 'motherboard',
    });
  } else if (
    chassis &&
    motherboard.formFactor &&
    !(chassis.supportedFormFactors ?? []).includes(motherboard.formFactor)
  ) {
    issues.push({
      code: 'compat.formFactorMismatch',
      severity: 'error',
      slot: 'motherboard',
      params: {
        mb: motherboard.formFactor,
        chassis: chassis.formFactor ?? '',
      },
    });
  }

  // 3. CPU
  if (!cpu || cpuCount < 1) {
    issues.push({
      code: 'compat.cpuRequired',
      severity: 'error',
      slot: 'cpu',
    });
  } else if (motherboard) {
    const maxCpus = motherboard.cpuSockets ?? 1;
    if (cpuCount > maxCpus) {
      issues.push({
        code: 'compat.cpuCountExceeded',
        severity: 'error',
        slot: 'cpu',
        params: { max: maxCpus },
      });
    }
    if (cpu.socket !== motherboard.socket) {
      issues.push({
        code: 'compat.socketMismatch',
        severity: 'error',
        slot: 'cpu',
        params: { expected: motherboard.socket ?? '' },
      });
    }
  }

  // 4. RAM
  if (!ram || ramCount < 1) {
    issues.push({
      code: 'compat.ramRequired',
      severity: 'error',
      slot: 'ram',
    });
  } else if (motherboard) {
    const maxRam = motherboard.ramSlots ?? 0;
    if (ramCount > maxRam) {
      issues.push({
        code: 'compat.ramCountExceeded',
        severity: 'error',
        slot: 'ram',
        params: { max: maxRam },
      });
    }
    if (ram.memoryType !== motherboard.memoryType) {
      issues.push({
        code: 'compat.memoryTypeMismatch',
        severity: 'error',
        slot: 'ram',
        params: { expected: motherboard.memoryType ?? '' },
      });
    }
  }

  // 5. GPU
  if (spec.gpuId && !gpu) {
    issues.push({
      code: 'compat.gpuMissingWarning',
      severity: 'warning',
      slot: 'gpu',
    });
  } else if (!gpu || gpuCount < 1) {
    issues.push({
      code: 'compat.gpuMissingWarning',
      severity: 'warning',
      slot: 'gpu',
    });
  } else {
    const maxGpuLimits: number[] = [];
    if (motherboard?.pcieGpuSlots !== undefined) maxGpuLimits.push(motherboard.pcieGpuSlots);
    if (chassis?.maxGpus !== undefined) maxGpuLimits.push(chassis.maxGpus);
    if (maxGpuLimits.length > 0) {
      const maxGpus = Math.min(...maxGpuLimits);
      if (gpuCount > maxGpus) {
        issues.push({
          code: 'compat.gpuCountExceeded',
          severity: 'error',
          slot: 'gpu',
          params: { max: maxGpus },
        });
      }
    }
  }

  // 6. Storage
  if (!storage || storageCount < 1) {
    issues.push({
      code: 'compat.storageRequired',
      severity: 'error',
      slot: 'storage',
    });
  } else {
    const maxStorageLimits: number[] = [];
    if (motherboard?.storagePorts !== undefined) maxStorageLimits.push(motherboard.storagePorts);
    if (chassis?.storageBays !== undefined) maxStorageLimits.push(chassis.storageBays);
    if (maxStorageLimits.length > 0) {
      const maxStorage = Math.min(...maxStorageLimits);
      if (storageCount > maxStorage) {
        issues.push({
          code: 'compat.storageCountExceeded',
          severity: 'error',
          slot: 'storage',
          params: { max: maxStorage },
        });
      }
    }
  }

  const stats = computeServerStats(spec);

  // 7. PSU
  if (!psu || psuCount < 1) {
    issues.push({
      code: 'compat.psuRequired',
      severity: 'error',
      slot: 'psu',
    });
  } else {
    if (chassis && psuCount > (chassis.psuBays ?? 1)) {
      issues.push({
        code: 'compat.psuCountExceeded',
        severity: 'error',
        slot: 'psu',
        params: { max: chassis.psuBays ?? 1 },
      });
    }
    const totalPsuWatts = (psu.psuCapacityWatts ?? 0) * psuCount;
    if (totalPsuWatts < stats.loadWatts) {
      issues.push({
        code: 'compat.psuInsufficient',
        severity: 'error',
        slot: 'psu',
        params: { psu: totalPsuWatts, load: Math.round(stats.loadWatts) },
      });
    } else if (totalPsuWatts < stats.loadWatts * SIM_CONSTANTS.PSU_TIGHT_MARGIN_RATIO) {
      issues.push({
        code: 'compat.psuTightMargin',
        severity: 'warning',
        slot: 'psu',
        params: { psu: totalPsuWatts, load: Math.round(stats.loadWatts) },
      });
    }
  }

  // 8. Cooling
  if (!cooling) {
    issues.push({
      code: 'compat.coolingRequired',
      severity: 'error',
      slot: 'cooling',
    });
  } else {
    const needsLiquid =
      chassis?.requiresLiquidCooling === true || gpu?.requiresLiquidCooling === true;
    const coolingKind = cooling.coolingKind ?? 'air';
    if (needsLiquid && coolingKind !== 'liquid' && coolingKind !== 'immersion') {
      issues.push({
        code: 'compat.requiresLiquidCooling',
        severity: 'error',
        slot: 'cooling',
      });
    } else if (
      chassis?.formFactor &&
      cooling.supportedFormFactors &&
      !cooling.supportedFormFactors.includes(chassis.formFactor)
    ) {
      issues.push({
        code: 'compat.coolingIncompatible',
        severity: 'error',
        slot: 'cooling',
      });
    } else if (stats.estimatedLoadTempC > SIM_CONSTANTS.COOLING_MAX_TEMP_C) {
      issues.push({
        code: 'compat.coolingInsufficient',
        severity: 'error',
        slot: 'cooling',
        params: { temp: Math.round(stats.estimatedLoadTempC) },
      });
    } else if (stats.estimatedLoadTempC > SIM_CONSTANTS.COOLING_WARN_TEMP_C) {
      issues.push({
        code: 'compat.coolingHighTemp',
        severity: 'warning',
        slot: 'cooling',
        params: { temp: Math.round(stats.estimatedLoadTempC) },
      });
    }
  }

  // 9. Network (optional — only flag if an invalid component ID was supplied)
  if (spec.networkId && !network) {
    issues.push({
      code: 'error.invalidComponent',
      severity: 'error',
      slot: 'network',
    });
  }

  const valid = issues.every((issue) => issue.severity !== 'error');
  return { valid, issues, stats };
}

export interface ServerSoftWarning {
  code: 'ramBelowHalfVram' | 'lowNicForMultiNode' | 'lowStorageForDataset';
  params?: Record<string, string | number>;
}

export function evaluateServerSoftWarnings(
  spec: ServerBuildSpec,
  stats: ServerComputedStats,
): ServerSoftWarning[] {
  const warnings: ServerSoftWarning[] = [];
  if (stats.vramGb > 0 && stats.ramGb < stats.vramGb * 0.5) {
    warnings.push({
      code: 'ramBelowHalfVram',
      params: { ramGb: stats.ramGb, vramGb: stats.vramGb },
    });
  }
  const gpuCount = spec.gpuId ? Math.max(0, Math.floor(spec.gpuCount)) : 0;
  if (gpuCount >= 2 && stats.networkGbps < 10) {
    warnings.push({
      code: 'lowNicForMultiNode',
      params: { networkGbps: stats.networkGbps, gpuCount },
    });
  }
  return warnings;
}

export function cloneBuildSpec(spec: ServerBuildSpec): ServerBuildSpec {
  return {
    chassisId: spec.chassisId,
    motherboardId: spec.motherboardId,
    cpuId: spec.cpuId,
    cpuCount: safeCount(spec.cpuCount),
    ramId: spec.ramId,
    ramCount: safeCount(spec.ramCount),
    gpuId: spec.gpuId,
    gpuCount: safeCount(spec.gpuCount),
    storageId: spec.storageId,
    storageCount: safeCount(spec.storageCount),
    psuId: spec.psuId,
    psuCount: safeCount(spec.psuCount),
    coolingId: spec.coolingId,
    networkId: spec.networkId,
  };
}

export function createServerTemplateRecord(
  id: string,
  name: string,
  spec: ServerBuildSpec,
  createdAtDay: number,
): ServerTemplate {
  const normalizedSpec = cloneBuildSpec(spec);
  return {
    id,
    name: name.trim(),
    spec: normalizedSpec,
    stats: computeServerStats(normalizedSpec),
    createdAtDay,
  };
}

export function createServerInstanceRecord(params: {
  id: string;
  name: string;
  templateId: string | null;
  facilityId: ServerInstance['facilityId'];
  rackId: string;
  spec: ServerBuildSpec;
  stats: ServerComputedStats;
  createdAtDay: number;
}): ServerInstance {
  return {
    id: params.id,
    name: params.name.trim(),
    templateId: params.templateId,
    facilityId: params.facilityId,
    rackId: params.rackId,
    spec: cloneBuildSpec(params.spec),
    stats: { ...params.stats },
    workload: 'idle',
    assignedProjectId: null,
    inferenceAssignments: [],
    wear: 0,
    status: 'ok',
    createdAtDay: params.createdAtDay,
  };
}

export const compatibilityEngine: CompatibilityEngine = {
  evaluateServerBuild,
};
