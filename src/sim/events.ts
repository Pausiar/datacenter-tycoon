import { CONTRACT_TEMPLATES } from '@/data/clients';
import { GAME_EVENT_DEFS, getGameEventDefByKind } from '@/data/events';
import { SIM_CONSTANTS } from './contracts';
import type { EventsEngine } from './contracts';
import { pushNotification, roundTo } from './notifications';
import { getResearchModifiers, hasResearch } from './research';
import { recalculateMarketShares } from './rivals';
import { nextRandom, pickOne, randomInt } from './rng';
import type {
  ActionResult,
  ActiveGameEvent,
  ComponentSlot,
  ContractOffer,
  EventHistoryEntry,
  FacilityId,
  GameEventDef,
  GameEventKind,
  GameState,
  RngState,
} from './types';

export const EVENT_MODIFIER_DEFAULTS = {
  heatwaveAmbientDeltaC: 6,
  heatwaveEcoAmbientDeltaC: 3,
  heatwaveBoostElectricityMult: 1.3,
  heatwaveEcoPerformanceMult: 0.8,
  heatwaveEcoWearRateMult: 0.7,
  gpuShortagePriceMult: 1.35,
  gpuSupplyDealPriceMult: 1.1,
  cyberAttackSlaPenalty: 0.45,
  cyberAttackAutoSocSlaPenalty: 0.05,
  hvacFailureCapacityMult: 0.55,
  powerOutageGeneratorCapMult: 0.75,
  techFairApiDemandMult: 1.25,
  techFairReputationBonus: 8,
  techFairRpBonus: 12,
  vipContractPayoutMult: 1.4,
  rivalBreakthroughQualityBoost: 2.5,
  rivalBreakthroughRepBoost: 1.5,
  brandCampaignReputationBonus: 5,
  expressRdGrantRpBonus: 15,
} as const;

export interface ActiveEventModifiers {
  powerOutageByFacility: Partial<Record<FacilityId, boolean>>;
  powerCapMultByFacility: Partial<Record<FacilityId, number>>;
  heatwaveAmbientDeltaC: number;
  electricityRateMult: number;
  performanceMult: number;
  wearRateMult: number;
  hvacCapacityMultByFacility: Partial<Record<FacilityId, number>>;
  gpuPriceMult: number;
  componentPriceMultipliers: Partial<Record<ComponentSlot, number>>;
  ddosSlaPenalty: number;
  apiDemandMult: number;
  revenueMult: number;
}

function appendHistory(
  history: EventHistoryEntry[],
  entry: EventHistoryEntry,
): EventHistoryEntry[] {
  return [entry, ...history].slice(0, SIM_CONSTANTS.EVENTS_MAX_HISTORY);
}

function computeComponentPriceMultipliers(
  activeEvents: ActiveGameEvent[],
): Partial<Record<ComponentSlot, number>> {
  let gpuMult = 1;
  for (const event of activeEvents) {
    if (event.kind === 'gpu_shortage') {
      const mult =
        event.chosenOptionId === 'supply_deal'
          ? EVENT_MODIFIER_DEFAULTS.gpuSupplyDealPriceMult
          : EVENT_MODIFIER_DEFAULTS.gpuShortagePriceMult;
      gpuMult = Math.max(gpuMult, mult);
    }
  }

  if (gpuMult > 1) {
    return { gpu: roundTo(gpuMult, 2) };
  }
  return {};
}

export function getActiveEventModifiers(state: GameState): ActiveEventModifiers {
  const powerOutageByFacility: Partial<Record<FacilityId, boolean>> = {};
  const powerCapMultByFacility: Partial<Record<FacilityId, number>> = {};
  const hvacCapacityMultByFacility: Partial<Record<FacilityId, number>> = {};
  let heatwaveAmbientDeltaC = 0;
  let electricityRateMult = 1;
  let performanceMult = 1;
  let wearRateMult = 1;
  let ddosSlaPenalty = 0;
  let apiDemandMult = 1;
  const revenueMult = 1;

  for (const event of state.events.activeEvents) {
    switch (event.kind) {
      case 'power_outage': {
        if (!event.targetFacilityId) break;
        if (event.chosenOptionId === 'rent_generator') {
          powerOutageByFacility[event.targetFacilityId] = false;
          const prev = powerCapMultByFacility[event.targetFacilityId] ?? 1;
          powerCapMultByFacility[event.targetFacilityId] = Math.min(
            prev,
            EVENT_MODIFIER_DEFAULTS.powerOutageGeneratorCapMult,
          );
        } else if (event.chosenOptionId !== 'ups_protected') {
          powerOutageByFacility[event.targetFacilityId] = true;
          powerCapMultByFacility[event.targetFacilityId] = 0;
        }
        break;
      }
      case 'heatwave': {
        if (event.chosenOptionId === 'boost_hvac') {
          electricityRateMult *= EVENT_MODIFIER_DEFAULTS.heatwaveBoostElectricityMult;
        } else if (event.chosenOptionId === 'eco_mode') {
          heatwaveAmbientDeltaC += EVENT_MODIFIER_DEFAULTS.heatwaveEcoAmbientDeltaC;
          performanceMult *= EVENT_MODIFIER_DEFAULTS.heatwaveEcoPerformanceMult;
          wearRateMult *= EVENT_MODIFIER_DEFAULTS.heatwaveEcoWearRateMult;
        } else {
          heatwaveAmbientDeltaC += EVENT_MODIFIER_DEFAULTS.heatwaveAmbientDeltaC;
        }
        break;
      }
      case 'cyber_attack': {
        if (event.chosenOptionId === 'auto_soc_blocked') {
          ddosSlaPenalty = Math.max(
            ddosSlaPenalty,
            EVENT_MODIFIER_DEFAULTS.cyberAttackAutoSocSlaPenalty,
          );
        } else if (event.chosenOptionId !== 'hire_soc') {
          ddosSlaPenalty = Math.max(
            ddosSlaPenalty,
            EVENT_MODIFIER_DEFAULTS.cyberAttackSlaPenalty,
          );
        }
        break;
      }
      case 'hvac_failure': {
        if (!event.targetFacilityId) break;
        if (
          event.chosenOptionId !== 'urgent_tech' &&
          event.chosenOptionId !== 'tech_auto_repaired'
        ) {
          const prev = hvacCapacityMultByFacility[event.targetFacilityId] ?? 1;
          hvacCapacityMultByFacility[event.targetFacilityId] = Math.min(
            prev,
            EVENT_MODIFIER_DEFAULTS.hvacFailureCapacityMult,
          );
        }
        break;
      }
      case 'tech_fair': {
        if (event.chosenOptionId === 'sponsor_booth') {
          apiDemandMult *= EVENT_MODIFIER_DEFAULTS.techFairApiDemandMult;
        }
        break;
      }
      case 'gpu_shortage':
      case 'vip_contract':
      case 'rival_breakthrough':
        break;
    }
  }

  const componentPriceMultipliers = computeComponentPriceMultipliers(state.events.activeEvents);
  const gpuPriceMult = componentPriceMultipliers.gpu ?? 1;

  return {
    powerOutageByFacility,
    powerCapMultByFacility,
    heatwaveAmbientDeltaC: roundTo(heatwaveAmbientDeltaC, 2),
    electricityRateMult: roundTo(electricityRateMult, 4),
    performanceMult: roundTo(performanceMult, 4),
    wearRateMult: roundTo(wearRateMult, 4),
    hvacCapacityMultByFacility,
    gpuPriceMult,
    componentPriceMultipliers,
    ddosSlaPenalty: roundTo(ddosSlaPenalty, 4),
    apiDemandMult: roundTo(apiDemandMult, 4),
    revenueMult,
  };
}

function syncPowerOutageFlags(state: GameState): GameState {
  const mods = getActiveEventModifiers(state);
  let changed = false;
  const nextFacilities = { ...state.facilities };

  for (const facId of Object.keys(state.facilities) as FacilityId[]) {
    const facility = state.facilities[facId];
    const shouldBeOut = Boolean(mods.powerOutageByFacility[facId]);
    if (facility.telemetry.powerOutageActive !== shouldBeOut) {
      changed = true;
      nextFacilities[facId] = {
        ...facility,
        telemetry: {
          ...facility.telemetry,
          powerOutageActive: shouldBeOut,
        },
      };
    }
  }

  if (!changed) return state;
  return {
    ...state,
    facilities: nextFacilities,
  };
}

function getUnlockedFacilityIds(state: GameState): FacilityId[] {
  return (Object.keys(state.facilities) as FacilityId[]).filter(
    (id) => state.facilities[id].unlocked,
  );
}

function hasActiveMaintenanceTech(state: GameState, facilityId: FacilityId): boolean {
  return state.employees.some(
    (e) =>
      e.role === 'maintenance_tech' &&
      e.assignedFacilityId === facilityId &&
      e.trainingCourseDaysLeft <= 0,
  );
}

function pickWeightedEventDef(
  state: GameState,
  defs: readonly GameEventDef[],
  rng: RngState,
): { def: GameEventDef; next: RngState } {
  const researchMods = getResearchModifiers(state);
  const weights = defs.map((def) => {
    if (def.kind === 'cyber_attack' && researchMods.cyberAttackMitigation > 0) {
      return Math.max(0.5, def.weight * (1 - researchMods.cyberAttackMitigation));
    }
    return def.weight;
  });

  const totalWeight = weights.reduce((sum, w) => sum + w, 0);
  const roll = nextRandom(rng);
  let cursor = roll.value * totalWeight;

  for (let i = 0; i < defs.length; i++) {
    cursor -= weights[i];
    if (cursor <= 0) {
      return { def: defs[i], next: roll.next };
    }
  }

  return { def: defs[defs.length - 1], next: roll.next };
}

function getEligibleEventDefs(state: GameState): GameEventDef[] {
  const activeKinds = new Set(state.events.activeEvents.map((e) => e.kind));
  const unlockedFacilities = getUnlockedFacilityIds(state);

  return GAME_EVENT_DEFS.filter((def) => {
    if (activeKinds.has(def.kind)) return false;
    if (def.requiresUnlockedFacility && unlockedFacilities.length === 0) return false;

    const lastOccurrence = state.events.history.find((h) => h.kind === def.kind);
    if (lastOccurrence && state.clock.day - lastOccurrence.day < def.cooldownDays) {
      return false;
    }

    return true;
  });
}

function getNextPendingModalId(
  activeEvents: ActiveGameEvent[],
  currentPendingId: string | null,
): string | null {
  if (
    currentPendingId &&
    activeEvents.some((e) => e.id === currentPendingId && !e.resolved)
  ) {
    return currentPendingId;
  }
  const unresolved = activeEvents.find((e) => !e.resolved);
  return unresolved?.id ?? null;
}

export function spawnEvent(
  state: GameState,
  kind: GameEventKind,
  targetFacilityOverride?: FacilityId,
): GameState {
  const def = getGameEventDefByKind(kind);
  if (!def) return state;

  let rng = state.rng;
  const durationRoll = randomInt(rng, def.minDurationTicks, def.maxDurationTicks);
  rng = durationRoll.next;
  const durationTicks = durationRoll.value;

  const eventId = `event_${state.nextIds.event}`;
  const unlockedFacilities = getUnlockedFacilityIds(state);
  let targetFacilityId: FacilityId | undefined;
  let params: Record<string, string | number> | undefined;

  if (kind === 'power_outage' || kind === 'hvac_failure') {
    if (targetFacilityOverride && state.facilities[targetFacilityOverride]?.unlocked) {
      targetFacilityId = targetFacilityOverride;
    } else if (unlockedFacilities.length > 0) {
      const pick = pickOne(rng, unlockedFacilities);
      rng = pick.next;
      targetFacilityId = pick.value;
    }
    if (targetFacilityId) {
      params = { facilityId: targetFacilityId };
    }
  }

  let nextState: GameState = {
    ...state,
    rng,
    nextIds: {
      ...state.nextIds,
      event: state.nextIds.event + 1,
    },
  };

  if (kind === 'power_outage' && targetFacilityId) {
    const facility = nextState.facilities[targetFacilityId];
    const requiredKw = Math.max(0, facility.telemetry.totalPowerKw);
    const durationHours = durationTicks / SIM_CONSTANTS.TICKS_PER_HOUR;
    const upsCoversLoad =
      facility.telemetry.upsBackupKw > 0 &&
      facility.telemetry.upsBackupKw >= requiredKw &&
      facility.telemetry.upsAutonomyHours >= durationHours;

    if (upsCoversLoad) {
      nextState = {
        ...nextState,
        events: {
          ...nextState.events,
          history: appendHistory(nextState.events.history, {
            id: eventId,
            kind,
            day: nextState.clock.day,
            choiceId: 'ups_protected',
          }),
        },
      };
      return pushNotification(nextState, {
        severity: 'success',
        type: 'event',
        code: 'notif.upsProtectedOutage',
        params: {
          facilityId: targetFacilityId,
          hours: roundTo(durationHours, 1),
        },
      });
    }
  }

  if (kind === 'hvac_failure' && targetFacilityId && hasActiveMaintenanceTech(nextState, targetFacilityId)) {
    nextState = {
      ...nextState,
      events: {
        ...nextState.events,
        history: appendHistory(nextState.events.history, {
          id: eventId,
          kind,
          day: nextState.clock.day,
          choiceId: 'tech_auto_repaired',
        }),
      },
    };
    return pushNotification(nextState, {
      severity: 'success',
      type: 'event',
      code: 'notif.hvacAutoRepaired',
      params: { facilityId: targetFacilityId },
    });
  }

  if (kind === 'cyber_attack' && hasResearch(nextState, 'auto_cyber_soc')) {
    const autoMitigatedEvent: ActiveGameEvent = {
      id: eventId,
      kind,
      severity: 'info',
      titleKey: def.titleKey,
      descriptionKey: def.descriptionKey,
      params,
      startedAtDay: nextState.clock.day,
      remainingTicks: durationTicks,
      resolved: true,
      chosenOptionId: 'auto_soc_blocked',
      choices: def.choices.map((c) => ({ ...c })),
    };

    nextState = {
      ...nextState,
      events: {
        ...nextState.events,
        activeEvents: [...nextState.events.activeEvents, autoMitigatedEvent],
        history: appendHistory(nextState.events.history, {
          id: eventId,
          kind,
          day: nextState.clock.day,
          choiceId: 'auto_soc_blocked',
        }),
      },
    };
    return pushNotification(nextState, {
      severity: 'success',
      type: 'event',
      code: 'notif.cyberAttackBlocked',
      params: { eventId },
    });
  }

  if (kind === 'rival_breakthrough' && nextState.rivals.length > 0) {
    const rivalPick = pickOne(nextState.rng, nextState.rivals);
    nextState = {
      ...nextState,
      rng: rivalPick.next,
      rivals: nextState.rivals.map((r) =>
        r.id === rivalPick.value.id
          ? {
              ...r,
              quality: Math.min(
                r.qualityCeiling,
                roundTo(r.quality + EVENT_MODIFIER_DEFAULTS.rivalBreakthroughQualityBoost, 1),
              ),
              reputation: Math.min(
                98,
                roundTo(r.reputation + EVENT_MODIFIER_DEFAULTS.rivalBreakthroughRepBoost, 1),
              ),
            }
          : r,
      ),
    };
    nextState = recalculateMarketShares(nextState);
    params = {
      rivalId: rivalPick.value.id,
      rivalName: rivalPick.value.name,
      modelName: rivalPick.value.modelName,
    };
  }

  const activeEvent: ActiveGameEvent = {
    id: eventId,
    kind,
    severity: def.severity,
    titleKey: def.titleKey,
    descriptionKey: def.descriptionKey,
    params,
    targetFacilityId,
    startedAtDay: nextState.clock.day,
    remainingTicks: durationTicks,
    resolved: false,
    chosenOptionId: null,
    choices: def.choices.map((c) => ({ ...c })),
  };

  const activeEvents = [...nextState.events.activeEvents, activeEvent];
  const componentPriceMultipliers = computeComponentPriceMultipliers(activeEvents);

  nextState = {
    ...nextState,
    events: {
      ...nextState.events,
      activeEvents,
      pendingModalEventId: nextState.events.pendingModalEventId ?? eventId,
      componentPriceMultipliers,
    },
  };

  nextState = syncPowerOutageFlags(nextState);

  return pushNotification(nextState, {
    severity: def.severity === 'opportunity' ? 'success' : def.severity,
    type: 'event',
    code: 'notif.eventTriggered',
    params: {
      eventId,
      kind,
      titleKey: def.titleKey,
      ...(params ?? {}),
    },
  });
}

function createVipContractOffer(state: GameState): {
  offer: ContractOffer;
  nextRng: RngState;
} {
  const unlockedTemplates = CONTRACT_TEMPLATES.filter(
    (tpl) => !tpl.requiresResearchId || hasResearch(state, tpl.requiresResearchId),
  );
  const highestTier = Math.max(...unlockedTemplates.map((t) => t.tier));
  const pool = unlockedTemplates.filter((t) => t.tier === highestTier);
  const pick = pickOne(state.rng, pool);
  const tpl = pick.value;

  const offer: ContractOffer = {
    ...tpl,
    offerId: `offer_${state.nextIds.offer}`,
    clientName: `VIP · ${tpl.clientName}`,
    dailyPayoutEur: Math.round(tpl.dailyPayoutEur * EVENT_MODIFIER_DEFAULTS.vipContractPayoutMult),
    expiresAtDay: state.clock.day + 4,
  };

  return { offer, nextRng: pick.next };
}

export function resolveEvent(
  state: GameState,
  eventId: string,
  choiceId: string,
): ActionResult {
  const event = state.events.activeEvents.find((e) => e.id === eventId);
  if (!event) {
    return { state, ok: false, errorCode: 'error.eventNotFound' };
  }

  if (event.resolved) {
    return { state, ok: false, errorCode: 'error.eventAlreadyResolved' };
  }

  const choice = event.choices.find((c) => c.id === choiceId);
  if (!choice) {
    return { state, ok: false, errorCode: 'error.invalidEventChoice' };
  }

  if (choice.requiresResearchId && !hasResearch(state, choice.requiresResearchId)) {
    return {
      state,
      ok: false,
      errorCode: 'error.researchRequired',
      errorParams: { nodeId: choice.requiresResearchId },
    };
  }

  const costEur = choice.costEur ?? 0;
  if (costEur > 0 && state.economy.balanceEur < costEur) {
    return {
      state,
      ok: false,
      errorCode: 'error.insufficientFunds',
      errorParams: {
        required: costEur,
        current: roundTo(state.economy.balanceEur, 2),
      },
    };
  }

  let reputation = state.reputation;
  let pointsRp = state.research.pointsRp;
  let availableOffers = state.availableOffers;
  let nextOfferId = state.nextIds.offer;
  let rng = state.rng;
  let keepActive = true;
  let researchCostAdd = 0;
  let maintenanceCostAdd = 0;
  let capexAdd = 0;
  let extraNotification: {
    severity: 'info' | 'success';
    code: string;
    params?: Record<string, string | number>;
  } | null = null;

  switch (event.kind) {
    case 'power_outage': {
      if (choiceId === 'rent_generator') {
        maintenanceCostAdd = costEur;
      }
      break;
    }
    case 'heatwave': {
      break;
    }
    case 'gpu_shortage': {
      if (choiceId === 'supply_deal') {
        capexAdd = costEur;
      }
      break;
    }
    case 'cyber_attack': {
      if (choiceId === 'hire_soc') {
        maintenanceCostAdd = costEur;
        keepActive = false;
      }
      break;
    }
    case 'hvac_failure': {
      if (choiceId === 'urgent_tech') {
        maintenanceCostAdd = costEur;
        keepActive = false;
      }
      break;
    }
    case 'tech_fair': {
      if (choiceId === 'sponsor_booth') {
        capexAdd = costEur;
        reputation = Math.min(100, reputation + EVENT_MODIFIER_DEFAULTS.techFairReputationBonus);
      } else if (choiceId === 'tech_visit') {
        researchCostAdd = costEur;
        pointsRp = roundTo(pointsRp + EVENT_MODIFIER_DEFAULTS.techFairRpBonus, 2);
        keepActive = false;
      }
      break;
    }
    case 'vip_contract': {
      keepActive = false;
      if (choiceId === 'accept_lead') {
        const vip = createVipContractOffer(state);
        rng = vip.nextRng;
        availableOffers = [vip.offer, ...state.availableOffers];
        nextOfferId += 1;
        extraNotification = {
          severity: 'success',
          code: 'notif.vipContractOffer',
          params: {
            client: vip.offer.clientName,
            payout: vip.offer.dailyPayoutEur,
          },
        };
      }
      break;
    }
    case 'rival_breakthrough': {
      keepActive = false;
      if (choiceId === 'brand_campaign') {
        capexAdd = costEur;
        reputation = Math.min(
          100,
          reputation + EVENT_MODIFIER_DEFAULTS.brandCampaignReputationBonus,
        );
      } else if (choiceId === 'express_rd_grant') {
        researchCostAdd = costEur;
        pointsRp = roundTo(pointsRp + EVENT_MODIFIER_DEFAULTS.expressRdGrantRpBonus, 2);
      }
      break;
    }
  }

  const nextActiveEvents: ActiveGameEvent[] = keepActive
    ? state.events.activeEvents.map((e) =>
        e.id === eventId
          ? { ...e, resolved: true, chosenOptionId: choiceId }
          : e,
      )
    : state.events.activeEvents.filter((e) => e.id !== eventId);

  const nextHistory = appendHistory(state.events.history, {
    id: event.id,
    kind: event.kind,
    day: state.clock.day,
    choiceId,
  });

  const componentPriceMultipliers = computeComponentPriceMultipliers(nextActiveEvents);
  const pendingModalEventId = getNextPendingModalId(
    nextActiveEvents,
    state.events.pendingModalEventId === eventId ? null : state.events.pendingModalEventId,
  );

  let nextState: GameState = {
    ...state,
    rng,
    reputation,
    availableOffers,
    research: {
      ...state.research,
      pointsRp,
    },
    economy: {
      ...state.economy,
      balanceEur: roundTo(state.economy.balanceEur - costEur, 2),
      dayAccumulator: {
        ...state.economy.dayAccumulator,
        maintenanceCostEur: roundTo(
          state.economy.dayAccumulator.maintenanceCostEur + maintenanceCostAdd,
          2,
        ),
        researchCostEur: roundTo(
          state.economy.dayAccumulator.researchCostEur + researchCostAdd,
          2,
        ),
        capexEur: roundTo(state.economy.dayAccumulator.capexEur + capexAdd, 2),
      },
      lifetimeExpensesEur: roundTo(state.economy.lifetimeExpensesEur + costEur, 2),
    },
    events: {
      ...state.events,
      activeEvents: nextActiveEvents,
      pendingModalEventId,
      history: nextHistory,
      componentPriceMultipliers,
    },
    nextIds: {
      ...state.nextIds,
      offer: nextOfferId,
    },
  };

  nextState = syncPowerOutageFlags(nextState);

  nextState = pushNotification(nextState, {
    severity: 'info',
    type: 'event',
    code: 'notif.eventResolved',
    params: {
      eventId,
      kind: event.kind,
      choiceId,
    },
  });

  if (extraNotification) {
    nextState = pushNotification(nextState, {
      severity: extraNotification.severity,
      type: 'event',
      code: extraNotification.code,
      params: extraNotification.params,
    });
  }

  return { state: nextState, ok: true };
}

export function dismissEventModal(state: GameState): GameState {
  if (state.events.pendingModalEventId === null) {
    return state;
  }
  return {
    ...state,
    events: {
      ...state.events,
      pendingModalEventId: null,
    },
  };
}

export function setEventsEnabled(state: GameState, enabled: boolean): GameState {
  const nextCheckDay = enabled
    ? Math.max(
        state.events.nextCheckDay,
        SIM_CONSTANTS.EVENTS_GRACE_PERIOD_DAYS + 1,
        state.clock.day + 1,
      )
    : state.events.nextCheckDay;

  return {
    ...state,
    events: {
      ...state.events,
      enabled,
      nextCheckDay,
    },
  };
}

export function stepEventsTick(state: GameState): GameState {
  if (state.events.activeEvents.length === 0) {
    return state;
  }

  const remaining: ActiveGameEvent[] = [];
  const expired: ActiveGameEvent[] = [];

  for (const event of state.events.activeEvents) {
    const nextTicks = event.remainingTicks - 1;
    if (nextTicks <= 0) {
      expired.push(event);
    } else {
      remaining.push({
        ...event,
        remainingTicks: nextTicks,
      });
    }
  }

  let nextHistory = state.events.history;
  for (const exp of expired) {
    if (!exp.resolved) {
      nextHistory = appendHistory(nextHistory, {
        id: exp.id,
        kind: exp.kind,
        day: state.clock.day,
        choiceId: null,
      });
    }
  }

  const componentPriceMultipliers = computeComponentPriceMultipliers(remaining);
  const pendingModalEventId = getNextPendingModalId(
    remaining,
    expired.some((e) => e.id === state.events.pendingModalEventId)
      ? null
      : state.events.pendingModalEventId,
  );

  let nextState: GameState = {
    ...state,
    events: {
      ...state.events,
      activeEvents: remaining,
      pendingModalEventId,
      history: nextHistory,
      componentPriceMultipliers,
    },
  };

  if (expired.length > 0) {
    nextState = syncPowerOutageFlags(nextState);
    for (const exp of expired) {
      nextState = pushNotification(nextState, {
        severity: 'info',
        type: 'event',
        code: 'notif.eventExpired',
        params: {
          eventId: exp.id,
          kind: exp.kind,
        },
      });
    }
  }

  return nextState;
}

export function stepEventsDaily(state: GameState): GameState {
  if (!state.events.enabled) {
    return state;
  }

  if (state.clock.day <= SIM_CONSTANTS.EVENTS_GRACE_PERIOD_DAYS) {
    return state;
  }

  if (state.clock.day < state.events.nextCheckDay) {
    return state;
  }

  if (state.events.activeEvents.length >= SIM_CONSTANTS.EVENTS_MAX_ACTIVE) {
    return state;
  }

  const intervalRoll = randomInt(
    state.rng,
    SIM_CONSTANTS.EVENTS_CHECK_INTERVAL_MIN_DAYS,
    SIM_CONSTANTS.EVENTS_CHECK_INTERVAL_MAX_DAYS,
  );
  const nextCheckDay = state.clock.day + intervalRoll.value;

  const eligible = getEligibleEventDefs(state);
  if (eligible.length === 0) {
    return {
      ...state,
      rng: intervalRoll.next,
      events: {
        ...state.events,
        nextCheckDay,
      },
    };
  }

  const picked = pickWeightedEventDef(state, eligible, intervalRoll.next);
  const scheduledState: GameState = {
    ...state,
    rng: picked.next,
    events: {
      ...state.events,
      nextCheckDay,
    },
  };

  return spawnEvent(scheduledState, picked.def.kind);
}

export function stepEvents(state: GameState): GameState {
  const afterTick = stepEventsTick(state);
  return stepEventsDaily(afterTick);
}

export const eventsEngine: EventsEngine = {
  stepEventsTick,
  stepEventsDaily,
  resolveEvent,
};
