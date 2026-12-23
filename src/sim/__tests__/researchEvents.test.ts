import { describe, expect, it } from 'vitest';
import { RESEARCH_NODES } from '@/data/research';
import { SIM_CONSTANTS } from '../contracts';
import {
  EVENT_MODIFIER_DEFAULTS,
  dismissEventModal,
  eventsEngine,
  getActiveEventModifiers,
  resolveEvent,
  setEventsEnabled,
  spawnEvent,
  stepEvents,
  stepEventsDaily,
  stepEventsTick,
} from '../events';
import { createInitialGameState } from '../initialState';
import {
  RESEARCH_CANCEL_REFUND_RATIO,
  SYNTHETIC_DATASET_COST_EUR,
  cancelResearch,
  generateSyntheticDataset,
  getMaxParallelResearchSlots,
  getResearchModifiers,
  getUnlockedResearchIds,
  hasResearch,
  isComponentUnlockedByResearch,
  isContractTierUnlockedByResearch,
  isDatasetUnlockedByResearch,
  isModelSizeUnlockedByResearch,
  isObjectUnlockedByResearch,
  researchEngine,
  startResearch,
  stepResearch,
  stepResearchTick,
} from '../research';
import type { EmployeeInstance, GameState } from '../types';

function withResearchResources(state: GameState, rp = 500, cashEur = 100000): GameState {
  return {
    ...state,
    research: {
      ...state.research,
      pointsRp: rp,
    },
    economy: {
      ...state.economy,
      balanceEur: cashEur,
    },
  };
}

function withUnlockedNodes(state: GameState, nodeIds: string[]): GameState {
  return {
    ...state,
    research: {
      ...state.research,
      unlockedNodeIds: [...nodeIds],
    },
  };
}

function makeMaintenanceTech(
  overrides: Partial<EmployeeInstance> = {},
): EmployeeInstance {
  return {
    id: 'emp_1',
    name: 'Clara Fix',
    role: 'maintenance_tech',
    seniority: 'mid',
    stars: 3,
    experience: 40,
    productivity: 1.0,
    monthlySalaryEur: 3800,
    motivation: 80,
    loyalty: 80,
    assignedFacilityId: 'garage',
    assignedProjectId: null,
    trainingCourseDaysLeft: 0,
    resignationWarningDays: 0,
    avatarSeed: 123,
    hiredAtDay: 1,
    ...overrides,
  };
}

describe('researchEngine', () => {
  it('covers all 33 research nodes across 5 branches and starts locked', () => {
    expect(RESEARCH_NODES).toHaveLength(33);
    const state = createInitialGameState({ seed: 101 });

    expect(getUnlockedResearchIds(state)).toEqual([]);
    expect(hasResearch(state, 'hw_pcie5_backplane')).toBe(false);
    expect(getMaxParallelResearchSlots(state)).toBe(1);
    expect(isComponentUnlockedByResearch(state, 'gpu_compucore_h900')).toBe(false);
    expect(isObjectUnlockedByResearch(state, 'rack_42u')).toBe(false);
    expect(isObjectUnlockedByResearch(state, 'rack_48u_hd')).toBe(false);
    expect(isModelSizeUnlockedByResearch(state, '30B')).toBe(false);
    expect(isModelSizeUnlockedByResearch(state, '70B')).toBe(false);
    expect(isContractTierUnlockedByResearch(state, 4)).toBe(false);
    expect(isContractTierUnlockedByResearch(state, 3)).toBe(true);
    expect(isDatasetUnlockedByResearch(state, 'dataset_open_code')).toBe(true);
    expect(isDatasetUnlockedByResearch(state, 'dataset_multilingual_corpus')).toBe(false);
  });

  it('enforces prerequisites, RP, cash, duplicate checks, and parallel slot limit', () => {
    const base = createInitialGameState({ seed: 102 });

    expect(startResearch(base, 'does_not_exist').errorCode).toBe('error.invalidResearch');
    expect(startResearch(base, 'hw_ecc_turbo').errorCode).toBe('error.researchPrereqMissing');
    expect(startResearch(base, 'hw_pcie5_backplane').errorCode).toBe('error.insufficientRp');

    const richRpPoorCash = withResearchResources(base, 100, 100);
    expect(startResearch(richRpPoorCash, 'hw_pcie5_backplane').errorCode).toBe(
      'error.insufficientFunds',
    );

    const ready = withResearchResources(base, 200, 50000);
    const started = startResearch(ready, 'hw_pcie5_backplane');
    expect(started.ok).toBe(true);
    expect(started.state.research.activeProjects).toHaveLength(1);
    expect(started.state.research.pointsRp).toBe(170);
    expect(started.state.economy.balanceEur).toBe(47000);
    expect(started.state.economy.dayAccumulator.researchCostEur).toBe(3000);
    expect(
      started.state.notifications.some((n) => n.code === 'notif.researchStarted'),
    ).toBe(true);

    expect(startResearch(started.state, 'hw_pcie5_backplane').errorCode).toBe(
      'error.researchInProgress',
    );
    expect(startResearch(started.state, 'ai_flash_attention').errorCode).toBe(
      'error.researchSlotsFull',
    );

    const unlocked = withUnlockedNodes(ready, ['hw_pcie5_backplane']);
    expect(startResearch(unlocked, 'hw_pcie5_backplane').errorCode).toBe(
      'error.alreadyResearched',
    );
  });

  it('supports canceling active research with partial refund', () => {
    const ready = withResearchResources(createInitialGameState({ seed: 103 }), 100, 20000);
    expect(cancelResearch(ready, 'hw_pcie5_backplane').errorCode).toBe(
      'error.researchNotInProgress',
    );

    const started = startResearch(ready, 'hw_pcie5_backplane').state;
    const cancelled = cancelResearch(started, 'hw_pcie5_backplane');
    expect(cancelled.ok).toBe(true);
    expect(cancelled.state.research.activeProjects).toHaveLength(0);
    expect(cancelled.state.research.pointsRp).toBe(70 + 30 * RESEARCH_CANCEL_REFUND_RATIO);
    expect(cancelled.state.economy.balanceEur).toBe(17000 + 3000 * RESEARCH_CANCEL_REFUND_RATIO);
    expect(cancelled.state.economy.dayAccumulator.researchCostEur).toBe(
      3000 * (1 - RESEARCH_CANCEL_REFUND_RATIO),
    );
    expect(
      cancelled.state.notifications.some((n) => n.code === 'notif.researchCancelled'),
    ).toBe(true);
  });

  it('advances RP with base rate + staff RP, completes nodes, and unlocks notifications', () => {
    const ready = withResearchResources(createInitialGameState({ seed: 104 }), 40, 20000);
    let state = startResearch(ready, 'ai_flash_attention').state; // 3 days

    state = stepResearch(state, 10);
    expect(state.research.dailyRpRate).toBe(SIM_CONSTANTS.BASE_DAILY_RP_RATE + 10);
    expect(state.research.pointsRp).toBe(15 + 12);
    expect(state.research.activeProjects[0].progressDays).toBe(1);

    state = researchEngine.stepResearch(state);
    expect(state.research.dailyRpRate).toBe(SIM_CONSTANTS.BASE_DAILY_RP_RATE);
    expect(state.research.activeProjects[0].progressDays).toBe(2);
    expect(hasResearch(state, 'ai_flash_attention')).toBe(false);

    state = stepResearch(state, 5);
    expect(state.research.activeProjects).toHaveLength(0);
    expect(hasResearch(state, 'ai_flash_attention')).toBe(true);
    expect(
      state.notifications.some(
        (n) =>
          n.code === 'notif.researchUnlocked' && n.params?.nodeId === 'ai_flash_attention',
      ),
    ).toBe(true);
  });

  it('supports tick-level research advancement matching 1 full day across 144 ticks', () => {
    const ready = withResearchResources(createInitialGameState({ seed: 105 }), 40, 20000);
    let state = startResearch(ready, 'ai_flash_attention').state; // 3 days
    state = {
      ...state,
      research: { ...state.research, dailyRpRate: 12 },
    };

    for (let i = 0; i < SIM_CONSTANTS.TICKS_PER_DAY * 3; i++) {
      state = stepResearchTick(state);
    }

    expect(hasResearch(state, 'ai_flash_attention')).toBe(true);
    expect(state.research.activeProjects).toHaveLength(0);
  });

  it('allows 2 simultaneous research projects once auto_parallel_rd is unlocked', () => {
    const unlocked = withResearchResources(
      withUnlockedNodes(createInitialGameState({ seed: 106 }), ['auto_parallel_rd']),
      300,
      50000,
    );

    expect(getMaxParallelResearchSlots(unlocked)).toBe(2);
    const first = startResearch(unlocked, 'hw_pcie5_backplane');
    expect(first.ok).toBe(true);
    const second = startResearch(first.state, 'ai_flash_attention');
    expect(second.ok).toBe(true);
    expect(second.state.research.activeProjects).toHaveLength(2);
    const third = startResearch(second.state, 'cool_aisle_containment');
    expect(third.ok).toBe(false);
    expect(third.errorCode).toBe('error.researchSlotsFull');
  });

  it('computes accurate aggregated research modifiers across all 33 nodes', () => {
    const allIds = RESEARCH_NODES.map((n) => n.id);
    const state = withUnlockedNodes(createInitialGameState({ seed: 107 }), allIds);
    const mods = getResearchModifiers(state);

    expect(mods.unlockedComponentIds).toEqual(
      expect.arrayContaining([
        'gpu_compucore_h900',
        'mb_xserver_gen2_4u',
        'nic_netpulse_400g',
        'gpu_compucore_h200',
        'gpu_compucore_b200_sxm',
        'nic_netpulse_1600g',
      ]),
    );
    expect(mods.unlockedObjectIds).toEqual(
      expect.arrayContaining([
        'rack_42u',
        'ups_industrial',
        'liquid_cooling_unit',
        'rack_48u_hd',
        'cdu_cooling_unit',
        'ups_megawatt_bank',
      ]),
    );
    expect(mods.unlockedModelSizes).toEqual(expect.arrayContaining(['30B', '70B', '120B']));
    expect(mods.unlockedDatasets).toEqual(
      expect.arrayContaining([
        'dataset_multilingual_corpus',
        'dataset_enterprise_monorepos',
        'dataset_scientific_arxiv_xl',
        'dataset_frontier_rl_traces',
      ]),
    );
    expect(mods.unlockedActions).toEqual(
      expect.arrayContaining(['GENERATE_SYNTHETIC_DATASET', 'ENQUEUE_AUTO_BUILD']),
    );
    expect(mods.maxContractTier).toBe(6);
    expect(mods.idlePowerMult).toBe(0.9);
    expect(mods.ioSpeedMult).toBe(1.1);
    expect(mods.trainingVramMult).toBe(0.82);
    expect(mods.trainingSpeedMult).toBe(1.15);
    expect(mods.modelBaseQualityBonus).toBe(4);
    expect(mods.inferenceEfficiencyMult).toBe(1.38);
    expect(mods.inferenceVramMult).toBe(0.72);
    expect(mods.multiModelOverheadMult).toBe(0.4);
    expect(mods.pueBonus).toBe(-0.11);
    expect(mods.hvacCapacityMult).toBe(1.15);
    expect(mods.electricityRateMult).toBe(0.8836);
    expect(mods.thermalThrottleThresholdBonusC).toBe(8);
    expect(mods.multiServerTrainingSpeedMult).toBe(1.6124);
    expect(mods.datasetQualityMult).toBe(1.05);
    expect(mods.bulkComponentDiscount).toBe(0.08);
    expect(mods.wearRateMult).toBe(0.75);
    expect(mods.cyberAttackMitigation).toBe(0.7);
    expect(mods.parallelResearchSlots).toBe(2);
    expect(mods.syntheticDatasetUnlocked).toBe(true);
    expect(mods.batchAssemblyUnlocked).toBe(true);
    expect(mods.cyberSocUnlocked).toBe(true);
    expect(isDatasetUnlockedByResearch(state, 'dataset_frontier_rl_traces')).toBe(true);
    expect(isContractTierUnlockedByResearch(state, 6)).toBe(true);
  });

  it('gates synthetic dataset generation behind data_synthetic_gen and funds', () => {
    const base = createInitialGameState({ seed: 108 });
    expect(generateSyntheticDataset(base, { specialty: 'coding' }).errorCode).toBe(
      'error.researchRequired',
    );

    const unlocked = withUnlockedNodes(base, ['data_synthetic_gen']);
    expect(
      generateSyntheticDataset(unlocked, { datasetId: 'dataset_open_code' }).errorCode,
    ).toBe('error.invalidDataset');

    const broke = {
      ...unlocked,
      economy: { ...unlocked.economy, balanceEur: 100 },
    };
    expect(generateSyntheticDataset(broke, { specialty: 'coding' }).errorCode).toBe(
      'error.insufficientFunds',
    );

    const generated = generateSyntheticDataset(unlocked, {
      name: 'SynthCode Alpha',
      specialty: 'coding',
    });
    expect(generated.ok).toBe(true);
    expect(generated.dataset?.isSynthetic).toBe(true);
    expect(generated.dataset?.requiresResearchId).toBe('data_synthetic_gen');
    expect(generated.state.ownedDatasetIds).toContain('dataset_synthetic_coding');
    expect(generated.state.economy.balanceEur).toBe(
      base.economy.balanceEur - SYNTHETIC_DATASET_COST_EUR,
    );
    expect(
      generated.state.notifications.some((n) => n.code === 'notif.syntheticDatasetGenerated'),
    ).toBe(true);

    expect(generateSyntheticDataset(generated.state, { specialty: 'coding' }).errorCode).toBe(
      'error.alreadyOwned',
    );
  });
});

describe('eventsEngine', () => {
  it('enforces the 5-day grace period even if nextCheckDay is forced low', () => {
    let state = createInitialGameState({ seed: 201 });
    for (let day = 1; day <= SIM_CONSTANTS.EVENTS_GRACE_PERIOD_DAYS; day++) {
      state = {
        ...state,
        clock: { ...state.clock, day },
        events: { ...state.events, nextCheckDay: 1 },
      };
      state = stepEventsDaily(state);
      expect(state.events.activeEvents).toHaveLength(0);
    }
  });

  it('respects events.enabled = false toggle and never rolls new events', () => {
    let state = createInitialGameState({ seed: 202 });
    state = setEventsEnabled(state, false);
    expect(state.events.enabled).toBe(false);

    for (let day = 6; day <= 40; day++) {
      state = {
        ...state,
        clock: { ...state.clock, day },
      };
      state = stepEventsDaily(state);
      expect(state.events.activeEvents).toHaveLength(0);
    }

    const reenabled = setEventsEnabled(
      { ...state, clock: { ...state.clock, day: 12 } },
      true,
    );
    expect(reenabled.events.enabled).toBe(true);
    expect(reenabled.events.nextCheckDay).toBeGreaterThan(12);
  });

  it('caps active events at EVENTS_MAX_ACTIVE (2)', () => {
    let state = createInitialGameState({ seed: 203 });
    state = { ...state, clock: { ...state.clock, day: 10 }, events: { ...state.events, nextCheckDay: 6 } };

    state = spawnEvent(state, 'heatwave');
    state = spawnEvent(state, 'gpu_shortage');
    expect(state.events.activeEvents).toHaveLength(2);

    const afterDaily = stepEventsDaily(state);
    expect(afterDaily.events.activeEvents).toHaveLength(2);
  });

  it('protects against power_outage automatically when UPS covers load and autonomy', () => {
    let state = createInitialGameState({ seed: 204 });
    state = {
      ...state,
      facilities: {
        ...state.facilities,
        garage: {
          ...state.facilities.garage,
          telemetry: {
            ...state.facilities.garage.telemetry,
            totalPowerKw: 8,
            upsBackupKw: 15,
            upsAutonomyHours: 24,
          },
        },
      },
    };

    const next = spawnEvent(state, 'power_outage', 'garage');
    expect(next.events.activeEvents).toHaveLength(0);
    expect(next.events.pendingModalEventId).toBeNull();
    expect(next.events.history[0]?.choiceId).toBe('ups_protected');
    expect(next.facilities.garage.telemetry.powerOutageActive).toBe(false);
    expect(next.notifications.some((n) => n.code === 'notif.upsProtectedOutage')).toBe(true);
  });

  it('resolves power_outage with generator rental (75% cap) vs downtime (0% cap)', () => {
    const base = createInitialGameState({ seed: 205 });

    const withOutageA = spawnEvent(base, 'power_outage', 'garage');
    const eventA = withOutageA.events.activeEvents[0];
    expect(withOutageA.facilities.garage.telemetry.powerOutageActive).toBe(true);
    expect(getActiveEventModifiers(withOutageA).powerCapMultByFacility.garage).toBe(0);

    const genRes = resolveEvent(withOutageA, eventA.id, 'rent_generator');
    expect(genRes.ok).toBe(true);
    expect(genRes.state.economy.balanceEur).toBe(base.economy.balanceEur - 1800);
    expect(genRes.state.facilities.garage.telemetry.powerOutageActive).toBe(false);
    expect(getActiveEventModifiers(genRes.state).powerCapMultByFacility.garage).toBe(
      EVENT_MODIFIER_DEFAULTS.powerOutageGeneratorCapMult,
    );

    const withOutageB = spawnEvent(base, 'power_outage', 'garage');
    const eventB = withOutageB.events.activeEvents[0];
    const downRes = resolveEvent(withOutageB, eventB.id, 'accept_downtime');
    expect(downRes.ok).toBe(true);
    expect(downRes.state.facilities.garage.telemetry.powerOutageActive).toBe(true);
    expect(getActiveEventModifiers(downRes.state).powerCapMultByFacility.garage).toBe(0);
  });

  it('handles heatwave, gpu_shortage, hvac_failure, cyber_attack, tech_fair, vip_contract, and rival_breakthrough', () => {
    const base = createInitialGameState({ seed: 206 });

    // heatwave boost_hvac vs eco_mode
    const hw = spawnEvent(base, 'heatwave');
    expect(getActiveEventModifiers(hw).heatwaveAmbientDeltaC).toBe(6);
    const hwBoost = resolveEvent(hw, hw.events.activeEvents[0].id, 'boost_hvac').state;
    expect(getActiveEventModifiers(hwBoost).heatwaveAmbientDeltaC).toBe(0);
    expect(getActiveEventModifiers(hwBoost).electricityRateMult).toBe(1.3);
    const hwEco = resolveEvent(hw, hw.events.activeEvents[0].id, 'eco_mode').state;
    expect(getActiveEventModifiers(hwEco).performanceMult).toBe(0.8);
    expect(getActiveEventModifiers(hwEco).wearRateMult).toBe(0.7);

    // gpu_shortage
    const shortage = spawnEvent(base, 'gpu_shortage');
    expect(shortage.events.componentPriceMultipliers.gpu).toBe(1.35);
    expect(getActiveEventModifiers(shortage).gpuPriceMult).toBe(1.35);
    const deal = resolveEvent(shortage, shortage.events.activeEvents[0].id, 'supply_deal').state;
    expect(deal.events.componentPriceMultipliers.gpu).toBe(1.1);
    expect(getActiveEventModifiers(deal).gpuPriceMult).toBe(1.1);

    // hvac_failure auto-repaired by maintenance_tech
    const withTech = { ...base, employees: [makeMaintenanceTech()] };
    const autoHvac = spawnEvent(withTech, 'hvac_failure', 'garage');
    expect(autoHvac.events.activeEvents).toHaveLength(0);
    expect(autoHvac.events.history[0]?.choiceId).toBe('tech_auto_repaired');
    expect(autoHvac.notifications.some((n) => n.code === 'notif.hvacAutoRepaired')).toBe(true);

    // hvac_failure manual vs urgent tech
    const hvac = spawnEvent(base, 'hvac_failure', 'garage');
    expect(getActiveEventModifiers(hvac).hvacCapacityMultByFacility.garage).toBe(0.55);
    const hvacUrgent = resolveEvent(hvac, hvac.events.activeEvents[0].id, 'urgent_tech').state;
    expect(hvacUrgent.events.activeEvents).toHaveLength(0);
    expect(hvacUrgent.economy.balanceEur).toBe(base.economy.balanceEur - 900);

    // cyber_attack auto-mitigated by auto_cyber_soc
    const withSoc = withUnlockedNodes(base, ['auto_cyber_soc']);
    const socAttack = spawnEvent(withSoc, 'cyber_attack');
    expect(socAttack.events.pendingModalEventId).toBeNull();
    expect(getActiveEventModifiers(socAttack).ddosSlaPenalty).toBe(0.05);
    expect(socAttack.notifications.some((n) => n.code === 'notif.cyberAttackBlocked')).toBe(true);

    // cyber_attack unmitigated vs hire_soc
    const attack = spawnEvent(base, 'cyber_attack');
    expect(getActiveEventModifiers(attack).ddosSlaPenalty).toBe(0.45);
    const hiredSoc = resolveEvent(attack, attack.events.activeEvents[0].id, 'hire_soc').state;
    expect(hiredSoc.events.activeEvents).toHaveLength(0);
    expect(getActiveEventModifiers(hiredSoc).ddosSlaPenalty).toBe(0);

    // tech_fair
    const fair = spawnEvent(base, 'tech_fair');
    const sponsored = resolveEvent(fair, fair.events.activeEvents[0].id, 'sponsor_booth').state;
    expect(sponsored.reputation).toBe(base.reputation + 8);
    expect(getActiveEventModifiers(sponsored).apiDemandMult).toBe(1.25);
    const visited = resolveEvent(fair, fair.events.activeEvents[0].id, 'tech_visit').state;
    expect(visited.research.pointsRp).toBe(base.research.pointsRp + 12);
    expect(visited.events.activeEvents).toHaveLength(0);

    // vip_contract
    const vip = spawnEvent(base, 'vip_contract');
    const accepted = resolveEvent(vip, vip.events.activeEvents[0].id, 'accept_lead').state;
    expect(accepted.availableOffers.length).toBe(base.availableOffers.length + 1);
    expect(accepted.availableOffers[0].clientName).toContain('VIP');
    expect(accepted.notifications.some((n) => n.code === 'notif.vipContractOffer')).toBe(true);

    // rival_breakthrough
    const rivalEvt = spawnEvent(base, 'rival_breakthrough');
    const targetRivalId = rivalEvt.events.activeEvents[0].params?.rivalId;
    const beforeQuality = base.rivals.find((r) => r.id === targetRivalId)?.quality ?? 0;
    const afterQuality = rivalEvt.rivals.find((r) => r.id === targetRivalId)?.quality ?? 0;
    expect(afterQuality).toBeGreaterThanOrEqual(beforeQuality);
    const grant = resolveEvent(
      rivalEvt,
      rivalEvt.events.activeEvents[0].id,
      'express_rd_grant',
    ).state;
    expect(grant.research.pointsRp).toBe(base.research.pointsRp + 15);
    expect(grant.economy.balanceEur).toBe(base.economy.balanceEur - 1500);
  });

  it('validates resolve errors and supports dismissing event modal', () => {
    const base = createInitialGameState({ seed: 207 });
    expect(resolveEvent(base, 'missing', 'choice').errorCode).toBe('error.eventNotFound');

    let state = spawnEvent(base, 'cyber_attack');
    const eventId = state.events.activeEvents[0].id;
    expect(state.events.pendingModalEventId).toBe(eventId);
    expect(resolveEvent(state, eventId, 'bad_choice').errorCode).toBe(
      'error.invalidEventChoice',
    );

    const broke = { ...state, economy: { ...state.economy, balanceEur: 10 } };
    expect(resolveEvent(broke, eventId, 'hire_soc').errorCode).toBe('error.insufficientFunds');

    state = dismissEventModal(state);
    expect(state.events.pendingModalEventId).toBeNull();

    const resolved = eventsEngine.resolveEvent(state, eventId, 'ride_it_out');
    expect(resolved.ok).toBe(true);
    expect(resolveEvent(resolved.state, eventId, 'ride_it_out').errorCode).toBe(
      'error.eventAlreadyResolved',
    );
  });

  it('expires timed events and clears price multipliers and power outage flags', () => {
    let state = createInitialGameState({ seed: 208 });
    state = spawnEvent(state, 'gpu_shortage');
    const remaining = state.events.activeEvents[0].remainingTicks;
    expect(state.events.componentPriceMultipliers.gpu).toBe(1.35);

    for (let i = 0; i < remaining; i++) {
      state = stepEventsTick(state);
    }

    expect(state.events.activeEvents).toHaveLength(0);
    expect(state.events.componentPriceMultipliers).toEqual({});
    expect(getActiveEventModifiers(state).gpuPriceMult).toBe(1);
    expect(state.events.history).toHaveLength(1);
    expect(state.events.history[0].choiceId).toBeNull();
    expect(state.notifications.some((n) => n.code === 'notif.eventExpired')).toBe(true);
  });

  it('replays deterministically for the same seed over 45 days', () => {
    const runSimulation = (seed: number) => {
      let state = createInitialGameState({ seed });
      for (let day = 1; day <= 45; day++) {
        state = { ...state, clock: { ...state.clock, day } };
        state = stepEvents(state);
        for (const event of [...state.events.activeEvents]) {
          if (!event.resolved) {
            const freeChoice =
              event.choices.find((c) => !c.costEur) ?? event.choices[event.choices.length - 1];
            const res = resolveEvent(state, event.id, freeChoice.id);
            if (res.ok) state = res.state;
          }
        }
      }
      return {
        history: state.events.history,
        nextCheckDay: state.events.nextCheckDay,
        rng: state.rng,
      };
    };

    const runA = runSimulation(7777);
    const runB = runSimulation(7777);
    expect(runA).toEqual(runB);
    expect(runA.history.length).toBeGreaterThan(0);
  });
});
