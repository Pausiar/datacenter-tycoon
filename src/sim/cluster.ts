import { getComponentById } from '@/data/components';
import type { ClusterEngine } from './contracts';
import { roundTo } from './notifications';
import type { ClusterGroup, FacilityId, GameState, ServerBuildSpec } from './types';

export function getClusterKey(
  facilityId: FacilityId,
  templateId: string | null,
  workload: ClusterGroup['workload'],
  assignedProjectId: string | null,
): string {
  return `${facilityId}:${templateId ?? 'custom'}:${workload}:${assignedProjectId ?? 'none'}`;
}

/**
 * Returns the effective rack U space consumed by a server spec.
 * Tower chassis report rackUnits = 0 in catalog, but occupy 2U slots on workbenches/racks
 * so a 4U workbench fits up to 2 towers or 2x 2U rack servers.
 */
export function getServerRackUnits(spec: ServerBuildSpec): number {
  const chassis = getComponentById(spec.chassisId);
  if (!chassis || chassis.slot !== 'chassis') return 0;
  return chassis.rackUnits && chassis.rackUnits > 0 ? chassis.rackUnits : 2;
}

export function getRackUsedUnits(state: GameState, rackId: string): number {
  let used = 0;
  for (const server of state.servers) {
    if (server.rackId !== rackId) continue;
    used += server.stats.rackUnits > 0 ? server.stats.rackUnits : 2;
  }
  return used;
}

export function buildClusterGroups(state: GameState, facilityId?: FacilityId): ClusterGroup[] {
  const map = new Map<string, ClusterGroup & { readSpeedWeightedSum: number }>();

  for (const server of state.servers) {
    if (facilityId && server.facilityId !== facilityId) continue;
    const templateId = server.templateId ?? 'custom';
    const key = getClusterKey(
      server.facilityId,
      server.templateId,
      server.workload,
      server.assignedProjectId,
    );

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
        readSpeedWeightedSum: 0,
      };
      map.set(key, group);
    }

    if (server.status === 'faulted') {
      group.faultedCount += 1;
      continue;
    }

    group.activeCount += 1;
    group.totalComputeTflops = roundTo(group.totalComputeTflops + server.stats.computeTflops, 2);
    group.totalVramGb += server.stats.vramGb;
    group.totalIdleWatts = roundTo(group.totalIdleWatts + server.stats.idleWatts, 2);
    group.totalLoadWatts = roundTo(group.totalLoadWatts + server.stats.loadWatts, 2);
    group.readSpeedWeightedSum += server.stats.storageReadGbps;
  }

  const result: ClusterGroup[] = [];
  for (const entry of map.values()) {
    const avgStorageReadGbps =
      entry.activeCount > 0 ? roundTo(entry.readSpeedWeightedSum / entry.activeCount, 2) : 0;
    result.push({
      key: entry.key,
      facilityId: entry.facilityId,
      templateId: entry.templateId,
      workload: entry.workload,
      assignedProjectId: entry.assignedProjectId,
      activeCount: entry.activeCount,
      faultedCount: entry.faultedCount,
      totalComputeTflops: entry.totalComputeTflops,
      totalVramGb: entry.totalVramGb,
      totalIdleWatts: entry.totalIdleWatts,
      totalLoadWatts: entry.totalLoadWatts,
      avgStorageReadGbps,
    });
  }

  return result;
}

export const clusterEngine: ClusterEngine = {
  buildClusterGroups,
  getRackUsedUnits,
  getServerRackUnits,
};
