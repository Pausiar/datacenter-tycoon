import { SIM_CONSTANTS } from '@/sim/contracts';
import type { GameEventDef, GameEventKind } from '@/sim/types';

export const EVENTS_DEFAULTS = {
  enabledByDefault: true,
  gracePeriodDays: SIM_CONSTANTS.EVENTS_GRACE_PERIOD_DAYS,
  checkIntervalMinDays: SIM_CONSTANTS.EVENTS_CHECK_INTERVAL_MIN_DAYS,
  checkIntervalMaxDays: SIM_CONSTANTS.EVENTS_CHECK_INTERVAL_MAX_DAYS,
  maxActiveEvents: SIM_CONSTANTS.EVENTS_MAX_ACTIVE,
  maxHistoryEntries: SIM_CONSTANTS.EVENTS_MAX_HISTORY,
} as const;

export const GAME_EVENT_DEFS: readonly GameEventDef[] = [
  {
    kind: 'power_outage',
    severity: 'danger',
    titleKey: 'event.power_outage.title',
    descriptionKey: 'event.power_outage.desc',
    weight: 14,
    minDurationTicks: 36, // 6h
    maxDurationTicks: 108, // 18h
    cooldownDays: 14,
    requiresUnlockedFacility: true,
    choices: [
      {
        id: 'rent_generator',
        labelKey: 'event.power_outage.choice.rent_generator.label',
        descriptionKey: 'event.power_outage.choice.rent_generator.desc',
        costEur: 1800,
      },
      {
        id: 'accept_downtime',
        labelKey: 'event.power_outage.choice.accept_downtime.label',
        descriptionKey: 'event.power_outage.choice.accept_downtime.desc',
      },
    ],
  },
  {
    kind: 'heatwave',
    severity: 'warning',
    titleKey: 'event.heatwave.title',
    descriptionKey: 'event.heatwave.desc',
    weight: 16,
    minDurationTicks: 288, // 2 days
    maxDurationTicks: 432, // 3 days
    cooldownDays: 15,
    choices: [
      {
        id: 'boost_hvac',
        labelKey: 'event.heatwave.choice.boost_hvac.label',
        descriptionKey: 'event.heatwave.choice.boost_hvac.desc',
      },
      {
        id: 'eco_mode',
        labelKey: 'event.heatwave.choice.eco_mode.label',
        descriptionKey: 'event.heatwave.choice.eco_mode.desc',
      },
    ],
  },
  {
    kind: 'gpu_shortage',
    severity: 'warning',
    titleKey: 'event.gpu_shortage.title',
    descriptionKey: 'event.gpu_shortage.desc',
    weight: 12,
    minDurationTicks: 1008, // 7 days
    maxDurationTicks: 1440, // 10 days
    cooldownDays: 22,
    choices: [
      {
        id: 'supply_deal',
        labelKey: 'event.gpu_shortage.choice.supply_deal.label',
        descriptionKey: 'event.gpu_shortage.choice.supply_deal.desc',
        costEur: 2000,
      },
      {
        id: 'wait_it_out',
        labelKey: 'event.gpu_shortage.choice.wait_it_out.label',
        descriptionKey: 'event.gpu_shortage.choice.wait_it_out.desc',
      },
    ],
  },
  {
    kind: 'cyber_attack',
    severity: 'danger',
    titleKey: 'event.cyber_attack.title',
    descriptionKey: 'event.cyber_attack.desc',
    weight: 11,
    minDurationTicks: 144, // 24h
    maxDurationTicks: 144,
    cooldownDays: 18,
    choices: [
      {
        id: 'hire_soc',
        labelKey: 'event.cyber_attack.choice.hire_soc.label',
        descriptionKey: 'event.cyber_attack.choice.hire_soc.desc',
        costEur: 2500,
      },
      {
        id: 'ride_it_out',
        labelKey: 'event.cyber_attack.choice.ride_it_out.label',
        descriptionKey: 'event.cyber_attack.choice.ride_it_out.desc',
      },
    ],
  },
  {
    kind: 'hvac_failure',
    severity: 'warning',
    titleKey: 'event.hvac_failure.title',
    descriptionKey: 'event.hvac_failure.desc',
    weight: 14,
    minDurationTicks: 144, // 24h
    maxDurationTicks: 144,
    cooldownDays: 14,
    requiresUnlockedFacility: true,
    choices: [
      {
        id: 'urgent_tech',
        labelKey: 'event.hvac_failure.choice.urgent_tech.label',
        descriptionKey: 'event.hvac_failure.choice.urgent_tech.desc',
        costEur: 900,
      },
      {
        id: 'manual_cooldown',
        labelKey: 'event.hvac_failure.choice.manual_cooldown.label',
        descriptionKey: 'event.hvac_failure.choice.manual_cooldown.desc',
      },
    ],
  },
  {
    kind: 'tech_fair',
    severity: 'opportunity',
    titleKey: 'event.tech_fair.title',
    descriptionKey: 'event.tech_fair.desc',
    weight: 15,
    minDurationTicks: 576, // 4 days
    maxDurationTicks: 576,
    cooldownDays: 18,
    choices: [
      {
        id: 'sponsor_booth',
        labelKey: 'event.tech_fair.choice.sponsor_booth.label',
        descriptionKey: 'event.tech_fair.choice.sponsor_booth.desc',
        costEur: 3500,
      },
      {
        id: 'tech_visit',
        labelKey: 'event.tech_fair.choice.tech_visit.label',
        descriptionKey: 'event.tech_fair.choice.tech_visit.desc',
        costEur: 500,
      },
    ],
  },
  {
    kind: 'vip_contract',
    severity: 'opportunity',
    titleKey: 'event.vip_contract.title',
    descriptionKey: 'event.vip_contract.desc',
    weight: 10,
    minDurationTicks: 288, // 48h
    maxDurationTicks: 288,
    cooldownDays: 16,
    choices: [
      {
        id: 'accept_lead',
        labelKey: 'event.vip_contract.choice.accept_lead.label',
        descriptionKey: 'event.vip_contract.choice.accept_lead.desc',
      },
      {
        id: 'decline_lead',
        labelKey: 'event.vip_contract.choice.decline_lead.label',
        descriptionKey: 'event.vip_contract.choice.decline_lead.desc',
      },
    ],
  },
  {
    kind: 'rival_breakthrough',
    severity: 'info',
    titleKey: 'event.rival_breakthrough.title',
    descriptionKey: 'event.rival_breakthrough.desc',
    weight: 8,
    minDurationTicks: 144, // 24h display window
    maxDurationTicks: 144,
    cooldownDays: 20,
    choices: [
      {
        id: 'brand_campaign',
        labelKey: 'event.rival_breakthrough.choice.brand_campaign.label',
        descriptionKey: 'event.rival_breakthrough.choice.brand_campaign.desc',
        costEur: 2000,
      },
      {
        id: 'express_rd_grant',
        labelKey: 'event.rival_breakthrough.choice.express_rd_grant.label',
        descriptionKey: 'event.rival_breakthrough.choice.express_rd_grant.desc',
        costEur: 1500,
      },
    ],
  },
] as const;

const EVENT_DEF_MAP = new Map<GameEventKind, GameEventDef>(
  GAME_EVENT_DEFS.map((e) => [e.kind, e]),
);

export function getGameEventDefByKind(kind: GameEventKind): GameEventDef | undefined {
  return EVENT_DEF_MAP.get(kind);
}
