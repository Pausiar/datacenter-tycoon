import { describe, expect, it } from 'vitest';
import {
  applyAction,
  canMoveObject,
  cloneRack,
  createInitialGameState,
  discardModel,
  ensureFloorStandForServer,
  evaluateBuildReadiness,
  evaluateContractHealth,
  findFreeFloorTile,
  moveObject,
  reassignContractModel,
  repayLoanEarly,
  takeLoan,
} from '../index';
import type { ServerBuildSpec } from '../types';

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
  networkId: 'nic_netpulse_10g',
};

const RACK_2U_SPEC: ServerBuildSpec = {
  chassisId: 'chassis_rack_2u',
  motherboardId: 'mb_xserver_b760',
  cpuId: 'cpu_xeonix_6240',
  cpuCount: 2,
  ramId: 'ram_hyperbit_128_ecc',
  ramCount: 2,
  gpuId: 'gpu_compucore_a400',
  gpuCount: 2,
  storageId: 'ssd_flashvolt_4tb',
  storageCount: 2,
  psuId: 'psu_voltcore_1600',
  psuCount: 2,
  coolingId: 'cool_cryoflow_high',
  networkId: null,
};

describe('Slice 2A sim engine wiring (v0.3)', () => {
  it('re-exports v0.3 helpers from src/sim/index.ts', () => {
    expect(typeof canMoveObject).toBe('function');
    expect(typeof moveObject).toBe('function');
    expect(typeof findFreeFloorTile).toBe('function');
    expect(typeof ensureFloorStandForServer).toBe('function');
    expect(typeof takeLoan).toBe('function');
    expect(typeof repayLoanEarly).toBe('function');
    expect(typeof reassignContractModel).toBe('function');
    expect(typeof evaluateContractHealth).toBe('function');
    expect(typeof discardModel).toBe('function');
    expect(typeof cloneRack).toBe('function');
    expect(typeof evaluateBuildReadiness).toBe('function');
  });

  it('wires MOVE_OBJECT and preserves mounted servers while refreshing telemetry', () => {
    let state = createInitialGameState({ seed: 201 });
    const workbench = state.facilities.garage.gridItems.find(
      (g) => g.objectType === 'workbench_rack',
    )!;
    const asm = applyAction(state, {
      type: 'ASSEMBLE_SERVER',
      name: 'Node-1',
      spec: TOWER_SPEC,
      rackId: workbench.rackId!,
      facilityId: 'garage',
      buyMissingParts: true,
    });
    expect(asm.ok).toBe(true);
    state = asm.state;
    const serverId = state.servers[0].id;

    const moved = applyAction(state, {
      type: 'MOVE_OBJECT',
      facilityId: 'garage',
      itemId: workbench.id,
      gridX: workbench.gridX + 1,
      gridY: workbench.gridY,
      rotation: 0,
    });
    expect(moved.ok).toBe(true);
    const movedItem = moved.state.facilities.garage.gridItems.find((g) => g.id === workbench.id)!;
    expect(movedItem.gridX).toBe(workbench.gridX + 1);
    expect(moved.state.racks.find((r) => r.id === workbench.rackId)?.serverIds).toEqual([serverId]);
    expect(moved.state.facilities.garage.telemetry.itPowerKw).toBeGreaterThan(0);

    const panel = moved.state.facilities.garage.gridItems.find(
      (g) => g.objectType === 'electrical_panel',
    )!;
    const fixedFail = applyAction(moved.state, {
      type: 'MOVE_OBJECT',
      facilityId: 'garage',
      itemId: panel.id,
      gridX: 0,
      gridY: 1,
    });
    expect(fixedFail.ok).toBe(false);
    expect(fixedFail.errorCode).toBe('error.objectFixed');
  });

  it('wires autoPlaceOnFloor for ASSEMBLE_SERVER, DUPLICATE_FROM_TEMPLATE, and MOVE_SERVER_TO_RACK', () => {
    let state = createInitialGameState({ seed: 202 });
    const racksBefore = state.racks.length;

    // Failed assemble with autoPlaceOnFloor must NOT leave an orphan floor_stand
    const failAsm = applyAction(state, {
      type: 'ASSEMBLE_SERVER',
      name: 'NoParts',
      spec: TOWER_SPEC,
      rackId: '',
      facilityId: 'garage',
      autoPlaceOnFloor: true,
      buyMissingParts: false,
    });
    expect(failAsm.ok).toBe(false);
    expect(failAsm.errorCode).toBe('error.insufficientInventory');
    expect(failAsm.state.racks.length).toBe(racksBefore);

    // Succeeding assemble with autoPlaceOnFloor creates a floor_stand
    const asm = applyAction(state, {
      type: 'ASSEMBLE_SERVER',
      name: 'Floor-1',
      spec: TOWER_SPEC,
      rackId: '',
      facilityId: 'garage',
      autoPlaceOnFloor: true,
      saveAsTemplate: true,
      templateName: 'FloorTpl',
      buyMissingParts: true,
    });
    expect(asm.ok).toBe(true);
    state = asm.state;
    const srv1 = state.servers[0];
    const stand1 = state.racks.find((r) => r.id === srv1.rackId)!;
    expect(stand1.objectType).toBe('floor_stand');
    expect(stand1.serverIds).toEqual([srv1.id]);

    // Duplicate from template directly onto floor
    const dup = applyAction(state, {
      type: 'DUPLICATE_FROM_TEMPLATE',
      templateId: state.templates[0].id,
      rackId: '',
      facilityId: 'garage',
      autoPlaceOnFloor: true,
      buyMissingParts: true,
    });
    expect(dup.ok).toBe(true);
    state = dup.state;
    const srv2 = state.servers[1];
    const stand2 = state.racks.find((r) => r.id === srv2.rackId)!;
    expect(stand2.objectType).toBe('floor_stand');
    expect(stand2.id).not.toBe(stand1.id);

    // Move srv1 off its floor_stand onto another floor spot
    const moved = applyAction(state, {
      type: 'MOVE_SERVER_TO_RACK',
      serverId: srv1.id,
      targetFacilityId: 'garage',
      targetRackId: '',
      autoPlaceOnFloor: true,
    });
    expect(moved.ok).toBe(true);
    const updatedSrv1 = moved.state.servers.find((s) => s.id === srv1.id)!;
    expect(updatedSrv1.rackId).not.toBe(stand1.id);
    const newStand = moved.state.racks.find((r) => r.id === updatedSrv1.rackId)!;
    expect(newStand.objectType).toBe('floor_stand');
    expect(moved.state.racks.find((r) => r.id === stand1.id)?.serverIds).toEqual([]);
  });

  it('wires MODIFY_SERVER_PARTS with 100% part return, net purchasing, and rack space validation', () => {
    let state = createInitialGameState({ seed: 203 });
    const asm = applyAction(state, {
      type: 'ASSEMBLE_SERVER',
      name: 'Mod-1',
      spec: TOWER_SPEC,
      rackId: 'rack_1',
      facilityId: 'garage',
      saveAsTemplate: true,
      buyMissingParts: true,
    });
    expect(asm.ok).toBe(true);
    state = asm.state;
    const srv = state.servers[0];
    expect(srv.templateId).not.toBeNull();

    // Swap GPU and remove NIC using inventory-only (give replacement GPU in inventory)
    state = {
      ...state,
      inventory: { ...state.inventory, gpu_vorta_9080: 1 },
    };
    const nextSpec: ServerBuildSpec = {
      ...srv.spec,
      gpuId: 'gpu_vorta_9080',
      gpuCount: 1,
      networkId: null,
    };
    const cashBeforeSwap = state.economy.balanceEur;
    const swapped = applyAction(state, {
      type: 'MODIFY_SERVER_PARTS',
      serverId: srv.id,
      nextSpec,
      buyMissingParts: false,
    });
    expect(swapped.ok).toBe(true);
    state = swapped.state;

    // Removed parts returned 100%, fitted GPU consumed, no cash spent
    expect(state.inventory.gpu_vorta_4080).toBe(1);
    expect(state.inventory.nic_netpulse_10g).toBe(1);
    expect(state.inventory.gpu_vorta_9080).toBeUndefined();
    expect(state.economy.balanceEur).toBe(cashBeforeSwap);

    const updated = state.servers[0];
    expect(updated.templateId).toBeNull();
    expect(updated.stats.vramGb).toBe(24);
    expect(updated.stats.networkGbps).toBe(1);
    expect(state.notifications.some((n) => n.code === 'notif.serverPartsModified')).toBe(true);

    // Upgrade to 2x gpu_vorta_9080 with sufficient PSU/cooling already in inventory
    state = {
      ...state,
      inventory: {
        ...state.inventory,
        psu_voltcore_1600: 1,
        cool_cryoflow_high: 1,
      },
    };
    const dualGpuSpec: ServerBuildSpec = {
      ...updated.spec,
      gpuCount: 2,
      psuId: 'psu_voltcore_1600',
      coolingId: 'cool_cryoflow_high',
    };
    const missingFail = applyAction(state, {
      type: 'MODIFY_SERVER_PARTS',
      serverId: srv.id,
      nextSpec: dualGpuSpec,
      buyMissingParts: false,
    });
    expect(missingFail.ok).toBe(false);
    expect(missingFail.errorCode).toBe('error.insufficientInventory');

    const cashBeforeBuy = state.economy.balanceEur;
    const buyUpgrade = applyAction(state, {
      type: 'MODIFY_SERVER_PARTS',
      serverId: srv.id,
      nextSpec: dualGpuSpec,
      buyMissingParts: true,
    });
    expect(buyUpgrade.ok).toBe(true);
    expect(buyUpgrade.state.servers[0].stats.vramGb).toBe(48);
    // Charged for only the 1 additional GPU (1999 EUR); old PSU & cooling returned to inventory
    expect(buyUpgrade.state.economy.balanceEur).toBe(cashBeforeBuy - 1999);
    expect(buyUpgrade.state.inventory.psu_voltcore_850).toBe(1);
    expect(buyUpgrade.state.inventory.cool_cryoflow_air).toBe(1);

    // Changing to 4U chassis in a rack with only 2U headroom fails with error.noSpaceInRack
    state = buyUpgrade.state;
    const secondTower = applyAction(state, {
      type: 'ASSEMBLE_SERVER',
      name: 'Blocker',
      spec: TOWER_SPEC,
      rackId: 'rack_1',
      facilityId: 'garage',
      buyMissingParts: true,
    });
    expect(secondTower.ok).toBe(true);
    const spaceFail = applyAction(secondTower.state, {
      type: 'MODIFY_SERVER_PARTS',
      serverId: srv.id,
      nextSpec: {
        chassisId: 'chassis_rack_4u',
        motherboardId: 'mb_xserver_pro_4u',
        cpuId: 'cpu_xeonix_6240',
        cpuCount: 1,
        ramId: 'ram_hyperbit_128_ecc',
        ramCount: 1,
        gpuId: 'gpu_vorta_9080',
        gpuCount: 1,
        storageId: 'ssd_flashvolt_4tb',
        storageCount: 1,
        psuId: 'psu_voltcore_1600',
        psuCount: 1,
        coolingId: 'cool_cryoflow_high',
        networkId: null,
      },
      buyMissingParts: true,
    });
    expect(spaceFail.ok).toBe(false);
    expect(spaceFail.errorCode).toBe('error.noSpaceInRack');
  });

  it('wires STRIP_SERVER_PART to return parts to inventory or sell directly and guards required slots', () => {
    let state = createInitialGameState({ seed: 204 });
    const asm = applyAction(state, {
      type: 'ASSEMBLE_SERVER',
      name: 'Strip-1',
      spec: RACK_2U_SPEC,
      rackId: 'rack_1',
      facilityId: 'garage',
      buyMissingParts: true,
    });
    expect(asm.ok).toBe(true);
    state = asm.state;
    const srvId = state.servers[0].id;

    // Required single slots blocked
    for (const slot of ['chassis', 'motherboard', 'cooling'] as const) {
      const res = applyAction(state, { type: 'STRIP_SERVER_PART', serverId: srvId, slot });
      expect(res.ok).toBe(false);
      expect(res.errorCode).toBe('error.cannotStripRequiredPart');
    }

    // Strip 1 GPU to inventory
    const stripGpu = applyAction(state, { type: 'STRIP_SERVER_PART', serverId: srvId, slot: 'gpu' });
    expect(stripGpu.ok).toBe(true);
    state = stripGpu.state;
    expect(state.inventory.gpu_compucore_a400).toBe(1);
    expect(state.servers[0].spec.gpuCount).toBe(1);
    expect(state.servers[0].stats.vramGb).toBe(24);
    expect(state.notifications.some((n) => n.code === 'notif.serverPartStripped')).toBe(true);

    // Strip remaining GPU with sellDirectly = true
    const cashBefore = state.economy.balanceEur;
    const stripSell = applyAction(state, {
      type: 'STRIP_SERVER_PART',
      serverId: srvId,
      slot: 'gpu',
      sellDirectly: true,
    });
    expect(stripSell.ok).toBe(true);
    state = stripSell.state;
    expect(state.servers[0].spec.gpuId).toBeNull();
    expect(state.servers[0].spec.gpuCount).toBe(0);
    expect(state.servers[0].stats.vramGb).toBe(0);
    expect(state.economy.balanceEur).toBeCloseTo(
      cashBefore + 1799 * state.economy.hardwareResaleFactor,
      2,
    );

    // Strip 1 CPU (from 2 -> 1 ok, then 1 -> 0 rejected)
    const stripCpu1 = applyAction(state, { type: 'STRIP_SERVER_PART', serverId: srvId, slot: 'cpu' });
    expect(stripCpu1.ok).toBe(true);
    state = stripCpu1.state;
    expect(state.servers[0].spec.cpuCount).toBe(1);
    const stripCpu2 = applyAction(state, { type: 'STRIP_SERVER_PART', serverId: srvId, slot: 'cpu' });
    expect(stripCpu2.ok).toBe(false);
    expect(stripCpu2.errorCode).toBe('error.cannotStripRequiredPart');

    // Missing optional NIC returns error.invalidComponent
    const stripNic = applyAction(state, { type: 'STRIP_SERVER_PART', serverId: srvId, slot: 'network' });
    expect(stripNic.ok).toBe(false);
    expect(stripNic.errorCode).toBe('error.invalidComponent');
  });

  it('wires DISCARD_MODEL, REASSIGN_CONTRACT_MODEL, TAKE_LOAN, REPAY_LOAN_EARLY, SET_TUTORIAL_COMPLETED, and SELL_SERVER', () => {
    let state = createInitialGameState({ seed: 205 });

    // Tutorial flag
    expect(state.flags.tutorialCompleted).toBe(false);
    const tut = applyAction(state, { type: 'SET_TUTORIAL_COMPLETED', completed: true });
    expect(tut.ok).toBe(true);
    expect(tut.state.flags.tutorialCompleted).toBe(true);
    state = tut.state;

    // Loans
    const cash0 = state.economy.balanceEur;
    const loanRes = applyAction(state, { type: 'TAKE_LOAN', offerId: 'loan_starter' });
    expect(loanRes.ok).toBe(true);
    state = loanRes.state;
    expect(state.economy.balanceEur).toBe(cash0 + 10000);
    const loanId = state.economy.activeLoans[0].id;

    const repayRes = applyAction(state, { type: 'REPAY_LOAN_EARLY', loanId });
    expect(repayRes.ok).toBe(true);
    state = repayRes.state;
    expect(state.economy.activeLoans).toHaveLength(0);
    expect(state.economy.balanceEur).toBe(cash0 - 1000);

    // Assemble a server on floor, sell it cleanly, confirm telemetry & unassignment
    const asm = applyAction(state, {
      type: 'ASSEMBLE_SERVER',
      name: 'Sell-1',
      spec: TOWER_SPEC,
      rackId: '',
      facilityId: 'garage',
      autoPlaceOnFloor: true,
      buyMissingParts: true,
    });
    expect(asm.ok).toBe(true);
    state = asm.state;
    const server = state.servers[0];

    // Add two published models + one active contract using model_1
    state = {
      ...state,
      models: [
        {
          id: 'model_1',
          name: 'Conv-A',
          size: '1B',
          specialty: 'conversational',
          datasetId: 'ds_starter_small',
          status: 'published',
          phase: 'publication',
          progressPct: 100,
          workCompletedTflopsH: 100,
          requiredWorkTflopsH: 100,
          lastLogProgressPct: 100,
          estimatedQuality: { overall: 70, reasoning: 68, coding: 66, knowledge: 73, efficiency: 78 },
          finalQuality: { overall: 70, reasoning: 68, coding: 66, knowledge: 73, efficiency: 78 },
          priceTier: 'standard',
          pricePerMillionTokensEur: 1.2,
          assignedTrainingServerIds: [],
          assignedInferenceServerIds: [server.id],
          inferenceCapacityUnits: 10,
          inferenceDemandUnits: 5,
          inferenceUtilization: 0.5,
          slaRatio: 1,
          organicDailyRevenueEur: 50,
          logs: [],
          createdAtDay: 1,
          completedAtDay: 1,
          publishedAtDay: 1,
        },
        {
          id: 'model_2',
          name: 'Conv-B',
          size: '1B',
          specialty: 'conversational',
          datasetId: 'ds_starter_small',
          status: 'published',
          phase: 'publication',
          progressPct: 100,
          workCompletedTflopsH: 100,
          requiredWorkTflopsH: 100,
          lastLogProgressPct: 100,
          estimatedQuality: { overall: 75, reasoning: 73, coding: 71, knowledge: 78, efficiency: 83 },
          finalQuality: { overall: 75, reasoning: 73, coding: 71, knowledge: 78, efficiency: 83 },
          priceTier: 'standard',
          pricePerMillionTokensEur: 1.2,
          assignedTrainingServerIds: [],
          assignedInferenceServerIds: [],
          inferenceCapacityUnits: 0,
          inferenceDemandUnits: 0,
          inferenceUtilization: 0,
          slaRatio: 0,
          organicDailyRevenueEur: 0,
          logs: [],
          createdAtDay: 1,
          completedAtDay: 1,
          publishedAtDay: 1,
        },
      ],
      servers: state.servers.map((s) =>
        s.id === server.id
          ? { ...s, workload: 'inference' as const, assignedProjectId: 'model_1' }
          : s,
      ),
      activeContracts: [
        {
          id: 'contract_1',
          templateId: 'tpl_1',
          clientName: 'Acme Corp',
          tier: 1,
          requiredSpecialty: 'conversational',
          minQuality: 50,
          assignedModelId: 'model_1',
          demandUnits: 5,
          dailyPayoutEur: 500,
          penaltyRate: 0.25,
          reputationReward: 5,
          startedAtDay: 1,
          endsAtDay: 11,
          daysRemaining: 10,
          strikes: 0,
          maxStrikes: 5,
          graceDaysRemaining: 2,
          lastSlaRatio: 1,
          lastPaidEur: 0,
          totalEarnedEur: 0,
        },
      ],
    };

    // Cannot discard model_1 while used by active contract
    const discardBlocked = applyAction(state, { type: 'DISCARD_MODEL', modelId: 'model_1' });
    expect(discardBlocked.ok).toBe(false);
    expect(discardBlocked.errorCode).toBe('error.modelInUseByContract');

    // Reassign contract to model_2
    const reassign = applyAction(state, {
      type: 'REASSIGN_CONTRACT_MODEL',
      contractId: 'contract_1',
      modelId: 'model_2',
    });
    expect(reassign.ok).toBe(true);
    state = reassign.state;
    expect(state.activeContracts[0].assignedModelId).toBe('model_2');

    // Now discarding model_1 succeeds, frees server, and recalculates market share
    const discarded = applyAction(state, { type: 'DISCARD_MODEL', modelId: 'model_1' });
    expect(discarded.ok).toBe(true);
    state = discarded.state;
    expect(state.models.map((m) => m.id)).toEqual(['model_2']);
    expect(state.servers[0].workload).toBe('idle');
    expect(state.servers[0].assignedProjectId).toBeNull();
    expect(state.playerMarketSharePct).toBeGreaterThan(0);

    // Sell server cleanly: refunds resale value, removes from floor_stand, updates telemetry
    const cashBeforeSell = state.economy.balanceEur;
    const expectedRefund = server.stats.buildCostEur * state.economy.hardwareResaleFactor;
    const sold = applyAction(state, { type: 'SELL_SERVER', serverId: server.id });
    expect(sold.ok).toBe(true);
    state = sold.state;
    expect(state.servers).toHaveLength(0);
    expect(state.racks.find((r) => r.id === server.rackId)?.serverIds).toEqual([]);
    expect(state.economy.balanceEur).toBeCloseTo(cashBeforeSell + expectedRefund, 2);
    expect(state.facilities.garage.telemetry.itPowerKw).toBe(0);
  });
});
