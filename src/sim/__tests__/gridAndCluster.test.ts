import { describe, expect, it } from 'vitest';
import {
  applyAction,
  clusterEngine,
  createInitialGameState,
  gridEngine,
  mountServerToRack,
} from '../index';
import { computeCloneRackQuote } from '../availability';
import {
  canMoveObject,
  cloneRack,
  ensureFloorStandForServer,
  findFreeFloorTile,
  moveObject,
} from '../grid';
import type { AIModelProject, ServerBuildSpec } from '../types';

const TOWER_SPEC: ServerBuildSpec = {
  chassisId: 'chassis_tower_dev',
  motherboardId: 'mb_xserver_m100',
  cpuId: 'cpu_vertex_7600',
  cpuCount: 1,
  ramId: 'ram_hyperbit_64',
  ramCount: 1,
  gpuId: 'gpu_vorta_4080',
  gpuCount: 1,
  storageId: 'ssd_flashvolt_2tb',
  storageCount: 1,
  psuId: 'psu_voltcore_850',
  psuCount: 1,
  coolingId: 'cool_cryoflow_air',
  networkId: null,
};

describe('GridEngine and ClusterEngine', () => {
  it('enforces bounds, blocked tiles, collisions, and wall mounting rules', () => {
    const state = createInitialGameState({ seed: 12 });

    // Out of bounds
    expect(gridEngine.canPlaceObject(state, 'garage', 'rack_12u', 8, 0).reasonCode).toBe('error.outOfBounds');
    expect(gridEngine.canPlaceObject(state, 'garage', 'rack_12u', -1, 0).reasonCode).toBe('error.outOfBounds');

    // Garage door blocked tile at (3,7)
    expect(gridEngine.canPlaceObject(state, 'garage', 'rack_12u', 3, 7).reasonCode).toBe('error.tileBlocked');

    // Occupied by starter workbench (1,1)-(2,1)
    expect(gridEngine.canPlaceObject(state, 'garage', 'rack_12u', 1, 1).reasonCode).toBe('error.tileOccupied');

    // Split A/C requires wall adjacency
    expect(gridEngine.canPlaceObject(state, 'garage', 'split_ac', 3, 3).reasonCode).toBe('error.wallRequired');
    expect(gridEngine.canPlaceObject(state, 'garage', 'split_ac', 0, 0).ok).toBe(true);

    // Chiller compact only allowed in nave-b1
    expect(gridEngine.canPlaceObject(state, 'garage', 'chiller_compact', 0, 5).reasonCode).toBe('error.objectNotAllowed');
  });

  it('handles 2x1 rotation footprints and blocks deleting fixed or non-empty racks', () => {
    let state = createInitialGameState({ seed: 12 });

    // Place a 2x1 workbench at (1, 5)
    const placed = gridEngine.placeObject(state, 'garage', 'workbench_rack', 1, 5, 0);
    expect(placed.ok).toBe(true);
    state = placed.state;

    const newItem = state.facilities.garage.gridItems.find((i) => i.gridX === 1 && i.gridY === 5)!;
    expect(newItem.rackId).toBeDefined();

    // Rotate 90deg -> footprint becomes 1x2 at (1,5)-(1,6), fits inside 8x8 garage
    const rotated = gridEngine.rotateObject(state, 'garage', newItem.id, 90);
    expect(rotated.ok).toBe(true);
    state = rotated.state;
    expect(state.facilities.garage.gridItems.find((i) => i.id === newItem.id)?.rotation).toBe(90);

    // Move workbench to (0, 6) and confirm it can't rotate 90deg out of bounds (y=6..7 ok, wait y=7 fails)
    const moved = moveObject(state, 'garage', newItem.id, 1, 7, 0);
    expect(moved.ok).toBe(true);
    expect(gridEngine.rotateObject(moved.state, 'garage', newItem.id, 90).errorCode).toBe('error.outOfBounds');

    // Electrical panel and garage door remain fixed; founder desk is now movable/removable
    const panel = state.facilities.garage.gridItems.find((i) => i.objectType === 'electrical_panel')!;
    expect(gridEngine.removeObject(state, 'garage', panel.id).errorCode).toBe('error.objectFixed');
    const desk = state.facilities.garage.gridItems.find((i) => i.objectType === 'founder_desk')!;
    expect(desk.fixed).toBe(false);
    expect(gridEngine.removeObject(state, 'garage', desk.id).ok).toBe(true);

    // Mount a server onto the new rack -> cannot remove rack while non-empty
    const asm = applyAction(state, {
      type: 'ASSEMBLE_SERVER',
      name: 'S-1',
      spec: TOWER_SPEC,
      rackId: newItem.rackId!,
      facilityId: 'garage',
      buyMissingParts: true,
    });
    expect(asm.ok).toBe(true);
    state = asm.state;
    expect(gridEngine.removeObject(state, 'garage', newItem.id).errorCode).toBe('error.rackNotEmpty');

    // Move server to starter rack -> now empty rack can be removed with 60% refund
    const serverId = state.servers[0].id;
    const balanceBefore = state.economy.balanceEur;
    const movedSrv = mountServerToRack(state, serverId, 'rack_1');
    expect(movedSrv.ok).toBe(true);
    state = movedSrv.state;
    const removed = gridEngine.removeObject(state, 'garage', newItem.id);
    expect(removed.ok).toBe(true);
    expect(removed.state.economy.balanceEur).toBe(balanceBefore + 400 * 0.6);
  });

  it('aggregates homogenous servers into ClusterGroups and excludes faulted servers', () => {
    let state = createInitialGameState({ seed: 22 });

    const r1 = applyAction(state, {
      type: 'ASSEMBLE_SERVER',
      name: 'T-1',
      spec: TOWER_SPEC,
      rackId: 'rack_1',
      facilityId: 'garage',
      saveAsTemplate: true,
      templateName: 'T',
      buyMissingParts: true,
    });
    state = r1.state;
    const r2 = applyAction(state, {
      type: 'DUPLICATE_FROM_TEMPLATE',
      templateId: state.templates[0].id,
      rackId: 'rack_1',
      facilityId: 'garage',
      buyMissingParts: true,
    });
    state = r2.state;

    // Mark second server faulted
    state = {
      ...state,
      servers: state.servers.map((s, idx) =>
        idx === 1 ? { ...s, status: 'faulted' as const, wear: 100 } : s,
      ),
    };

    const groups = clusterEngine.buildClusterGroups(state, 'garage');
    expect(groups).toHaveLength(1);
    expect(groups[0].activeCount).toBe(1);
    expect(groups[0].faultedCount).toBe(1);
    expect(groups[0].totalComputeTflops).toBe(state.servers[0].stats.computeTflops);
    expect(groups[0].totalVramGb).toBe(16);
    expect(clusterEngine.getRackUsedUnits(state, 'rack_1')).toBe(4);
  });

  it('validates canMoveObject ignoring self tiles and preserves rack serverIds on moveObject', () => {
    let state = createInitialGameState({ seed: 30 });
    const workbench = state.facilities.garage.gridItems.find(
      (i) => i.objectType === 'workbench_rack',
    )!;
    const asm = applyAction(state, {
      type: 'ASSEMBLE_SERVER',
      name: 'M-1',
      spec: TOWER_SPEC,
      rackId: workbench.rackId!,
      facilityId: 'garage',
      buyMissingParts: true,
    });
    expect(asm.ok).toBe(true);
    state = asm.state;

    // Shifting 1 tile right overlaps its own old tile (2,1) and must still be allowed
    expect(canMoveObject(state, 'garage', workbench.id, workbench.gridX + 1, workbench.gridY).ok).toBe(true);
    expect(gridEngine.canMoveObject?.(state, 'garage', workbench.id, workbench.gridX, workbench.gridY, 90).ok).toBe(true);

    // Moving onto fixed electrical_panel is blocked
    const panel = state.facilities.garage.gridItems.find((i) => i.objectType === 'electrical_panel')!;
    expect(canMoveObject(state, 'garage', workbench.id, panel.gridX, panel.gridY).reasonCode).toBe('error.tileOccupied');
    expect(canMoveObject(state, 'garage', panel.id, 0, 1).reasonCode).toBe('error.objectFixed');

    const moved = moveObject(state, 'garage', workbench.id, workbench.gridX + 1, workbench.gridY, 0);
    expect(moved.ok).toBe(true);
    const movedItem = moved.state.facilities.garage.gridItems.find((i) => i.id === workbench.id)!;
    expect(movedItem.gridX).toBe(workbench.gridX + 1);
    expect(movedItem.gridY).toBe(workbench.gridY);
    expect(movedItem.rackId).toBe(workbench.rackId);
    const movedRack = moved.state.racks.find((r) => r.id === workbench.rackId)!;
    expect(movedRack.gridX).toBe(workbench.gridX + 1);
    expect(movedRack.serverIds).toEqual([state.servers[0].id]);
  });

  it('auto-places free floor_stand via findFreeFloorTile and ensureFloorStandForServer', () => {
    let state = createInitialGameState({ seed: 31 });
    state = { ...state, economy: { ...state.economy, balanceEur: -100 } };

    const freeTile = findFreeFloorTile(state, 'garage', 1, 1);
    expect(freeTile).not.toBeNull();

    const ensured = ensureFloorStandForServer(state, 'garage', 2);
    expect(ensured.ok).toBe(true);
    expect(ensured.rackId).toBeTruthy();

    const standRack = ensured.state.racks.find((r) => r.id === ensured.rackId)!;
    expect(standRack.objectType).toBe('floor_stand');
    expect(standRack.capacityU).toBe(4);
    expect(standRack.label).toMatch(/^Suelo #/);
    expect(ensured.state.economy.balanceEur).toBe(-100);
  });

  it('allows removing decor items including office_glass while keeping structural items fixed', () => {
    let state = createInitialGameState({ seed: 32 });
    const sofa = state.facilities.garage.gridItems.find((i) => i.objectType === 'sofa_rug')!;
    const boxes = state.facilities.garage.gridItems.find((i) => i.objectType === 'cardboard_boxes')!;
    const desk = state.facilities.garage.gridItems.find((i) => i.objectType === 'founder_desk')!;
    const door = state.facilities.garage.gridItems.find((i) => i.objectType === 'garage_door')!;
    const panel = state.facilities.garage.gridItems.find((i) => i.objectType === 'electrical_panel')!;

    expect(gridEngine.removeObject(state, 'garage', door.id).errorCode).toBe('error.objectFixed');
    expect(gridEngine.removeObject(state, 'garage', panel.id).errorCode).toBe('error.objectFixed');

    for (const item of [sofa, boxes, desk]) {
      const res = gridEngine.removeObject(state, 'garage', item.id);
      expect(res.ok).toBe(true);
      state = res.state;
    }

    // Unlock office-c and verify office_glass can be removed
    state = {
      ...state,
      facilities: {
        ...state.facilities,
        'office-c': { ...state.facilities['office-c'], unlocked: true },
      },
    };
    const glass = state.facilities['office-c'].gridItems.find((i) => i.objectType === 'office_glass')!;
    expect(gridEngine.removeObject(state, 'office-c', glass.id).ok).toBe(true);
  });

  it('supports 5 facilities, new placeables, allowedFacilityIds, and 2x2 rotation footprints', () => {
    let state = createInitialGameState({ seed: 40 });
    expect(gridEngine.canPlaceObject(state, 'metro-dc', 'rack_12u', 0, 0).reasonCode).toBe(
      'error.facilityLocked',
    );

    state = {
      ...state,
      economy: { ...state.economy, balanceEur: 500000 },
      research: {
        ...state.research,
        unlockedNodeIds: ['hw_rack_48u_hd', 'cool_cdu_manifold', 'power_megawatt_ups'],
      },
      facilities: {
        ...state.facilities,
        'office-c': { ...state.facilities['office-c'], unlocked: true },
        'metro-dc': { ...state.facilities['metro-dc'], unlocked: true },
        'campus-hq': { ...state.facilities['campus-hq'], unlocked: true },
      },
    };

    expect(gridEngine.canPlaceObject(state, 'garage', 'rack_48u_hd', 0, 0).reasonCode).toBe(
      'error.objectNotAllowed',
    );
    expect(gridEngine.canPlaceObject(state, 'office-c', 'rack_48u_hd', 1, 1).ok).toBe(true);
    expect(gridEngine.canPlaceObject(state, 'metro-dc', 'cdu_cooling_unit', 0, 0).ok).toBe(true);
    expect(gridEngine.canPlaceObject(state, 'campus-hq', 'ups_megawatt_bank', 0, 0).ok).toBe(true);
    expect(gridEngine.canPlaceObject(state, 'office-c', 'cdu_cooling_unit', 1, 1).reasonCode).toBe(
      'error.objectNotAllowed',
    );

    expect(gridEngine.canPlaceObject(state, 'metro-dc', 'rack_12u', 7, 13).reasonCode).toBe(
      'error.tileBlocked',
    );
    expect(gridEngine.canPlaceObject(state, 'campus-hq', 'rack_12u', 8, 15).reasonCode).toBe(
      'error.tileBlocked',
    );
    expect(gridEngine.canPlaceObject(state, 'metro-dc', 'rack_12u', 16, 0).reasonCode).toBe(
      'error.outOfBounds',
    );
    expect(gridEngine.canPlaceObject(state, 'campus-hq', 'rack_12u', 0, 16).reasonCode).toBe(
      'error.outOfBounds',
    );

    const placedCdu = gridEngine.placeObject(state, 'metro-dc', 'cdu_cooling_unit', 2, 2, 90);
    expect(placedCdu.ok).toBe(true);
    state = placedCdu.state;
    const cdu = state.facilities['metro-dc'].gridItems.find((i) => i.objectType === 'cdu_cooling_unit')!;
    expect(cdu.width).toBe(2);
    expect(cdu.height).toBe(2);
    expect(cdu.rotation).toBe(90);
    expect(gridEngine.canPlaceObject(state, 'metro-dc', 'ups_megawatt_bank', 3, 3).reasonCode).toBe(
      'error.tileOccupied',
    );

    const placedHd = gridEngine.placeObject(state, 'office-c', 'rack_48u_hd', 1, 3, 0);
    expect(placedHd.ok).toBe(true);
    const hdRack = placedHd.state.racks.find((r) => r.objectType === 'rack_48u_hd')!;
    expect(hdRack.capacityU).toBe(48);
    expect(hdRack.label).toMatch(/^Rack 48U HD #/);

    const lockedResearch = {
      ...placedHd.state,
      research: { ...placedHd.state.research, unlockedNodeIds: [] },
    };
    expect(
      gridEngine.canPlaceObject(lockedResearch, 'campus-hq', 'ups_megawatt_bank', 1, 1).reasonCode,
    ).toBe('error.researchLocked');
  });

  it('clones a rack with inventory reuse, missing-part purchase, and optional inference copy', () => {
    let state = createInitialGameState({ seed: 41 });
    state = { ...state, economy: { ...state.economy, balanceEur: 80000 } };

    const placed = gridEngine.placeObject(state, 'garage', 'rack_12u', 5, 5, 0);
    expect(placed.ok).toBe(true);
    state = placed.state;
    const sourceRack = state.racks.find((r) => r.objectType === 'rack_12u')!;

    const assembled = applyAction(state, {
      type: 'ASSEMBLE_SERVER',
      name: 'CloneSrc',
      spec: TOWER_SPEC,
      rackId: sourceRack.id,
      facilityId: 'garage',
      buyMissingParts: true,
    });
    expect(assembled.ok).toBe(true);
    state = assembled.state;

    const published: AIModelProject = {
      id: 'model_pub',
      name: 'Pub-1B',
      size: '1B',
      specialty: 'conversational',
      datasetId: 'dataset_web_public',
      status: 'published',
      phase: 'publication',
      progressPct: 100,
      workCompletedTflopsH: 100,
      requiredWorkTflopsH: 100,
      lastLogProgressPct: 100,
      estimatedQuality: { overall: 60, reasoning: 60, coding: 60, knowledge: 60, efficiency: 60 },
      finalQuality: { overall: 60, reasoning: 60, coding: 60, knowledge: 60, efficiency: 60 },
      priceTier: 'standard',
      pricePerMillionTokensEur: 2,
      assignedTrainingServerIds: [],
      assignedInferenceServerIds: [state.servers[0].id],
      inferenceCapacityUnits: 10,
      inferenceDemandUnits: 8,
      inferenceUtilization: 0.8,
      slaRatio: 1,
      organicDailyRevenueEur: 0,
      logs: [],
      createdAtDay: 1,
      completedAtDay: 1,
      publishedAtDay: 1,
    };

    state = {
      ...state,
      models: [published],
      servers: state.servers.map((s) => ({
        ...s,
        workload: 'inference' as const,
        assignedProjectId: published.id,
        inferenceAssignments: [{ modelId: published.id, vramGb: 4, weightPct: 100 }],
      })),
    };

    const quote = computeCloneRackQuote(state, sourceRack.id, 'garage', true);
    expect(quote.ok).toBe(true);
    expect(quote.serverCount).toBe(1);
    expect(quote.hasInferenceServers).toBe(true);
    expect(quote.frameCostEur).toBe(900);

    const clonedIdle = cloneRack(state, sourceRack.id, 'garage', 6, 5, 0, true, false);
    expect(clonedIdle.ok).toBe(true);
    const idleCloneRack = clonedIdle.state.racks.find((r) => r.id !== sourceRack.id && r.objectType === 'rack_12u')!;
    expect(idleCloneRack.serverIds).toHaveLength(1);
    const idleClone = clonedIdle.state.servers.find((s) => s.id === idleCloneRack.serverIds[0])!;
    expect(idleClone.workload).toBe('idle');
    expect(idleClone.inferenceAssignments).toEqual([]);
    expect(clonedIdle.state.economy.balanceEur).toBeCloseTo(
      state.economy.balanceEur - quote.totalCostEur,
      2,
    );
    expect(clonedIdle.state.facilities.garage.telemetry.totalPowerKw).toBeGreaterThan(
      state.facilities.garage.telemetry.totalPowerKw,
    );

    const clonedCopy = cloneRack(state, sourceRack.id, 'garage', 6, 5, 0, true, true);
    expect(clonedCopy.ok).toBe(true);
    const copyRack = clonedCopy.state.racks.find((r) => r.serverIds.length === 1 && r.id !== sourceRack.id)!;
    const copyServer = clonedCopy.state.servers.find((s) => s.id === copyRack.serverIds[0])!;
    expect(copyServer.workload).toBe('inference');
    expect(copyServer.assignedProjectId).toBe(published.id);
    expect(copyServer.inferenceAssignments[0]?.modelId).toBe(published.id);
    expect(
      clonedCopy.state.models[0].assignedInferenceServerIds,
    ).toContain(copyServer.id);

    const occupied = cloneRack(clonedIdle.state, sourceRack.id, 'garage', 6, 5, 0, true, false);
    expect(occupied.ok).toBe(false);
    expect(occupied.errorCode).toBe('error.tileOccupied');

    const lockedTarget = cloneRack(state, sourceRack.id, 'nave-b1', 0, 0, 0, true, false);
    expect(lockedTarget.ok).toBe(false);
    expect(lockedTarget.errorCode).toBe('error.facilityLocked');
  });
});
