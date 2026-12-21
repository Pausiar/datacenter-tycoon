import type {
  AIModelSize,
  ApiPriceTier,
  ClientPricingTierConfig,
  ContractTemplate,
  ModelSizeConfig,
} from '@/sim/types';

export const MODEL_SIZE_CONFIGS: readonly ModelSizeConfig[] = [
  {
    size: '1B',
    labelKey: 'ai.size.1B',
    minVramGb: 16,
    requiredWorkTflopsH: 900,
    setupCostEur: 500,
    archBaseQuality: 42,
    inferenceEfficiency: 1.6,
    baseApiDemandUnits: 120,
  },
  {
    size: '3B',
    labelKey: 'ai.size.3B',
    minVramGb: 24,
    requiredWorkTflopsH: 2600,
    setupCostEur: 1500,
    archBaseQuality: 54,
    inferenceEfficiency: 1.15,
    baseApiDemandUnits: 210,
  },
  {
    size: '7B',
    labelKey: 'ai.size.7B',
    minVramGb: 48,
    requiredWorkTflopsH: 7500,
    setupCostEur: 4000,
    archBaseQuality: 64,
    inferenceEfficiency: 0.85,
    baseApiDemandUnits: 340,
  },
  {
    size: '13B',
    labelKey: 'ai.size.13B',
    minVramGb: 96,
    requiredWorkTflopsH: 19000,
    setupCostEur: 10000,
    archBaseQuality: 73,
    inferenceEfficiency: 0.55,
    baseApiDemandUnits: 520,
  },
  {
    size: '30B',
    labelKey: 'ai.size.30B',
    minVramGb: 192,
    requiredWorkTflopsH: 48000,
    setupCostEur: 22000,
    archBaseQuality: 78,
    inferenceEfficiency: 0.35,
    baseApiDemandUnits: 860,
    requiresResearchId: 'ai_distributed_30b',
  },
] as const;

export const API_PRICING_TIERS: readonly ClientPricingTierConfig[] = [
  {
    id: 'economy',
    nameKey: 'clients.pricing.economy',
    pricePerMillionTokensEur: 0.6,
    priceIndex: 25,
    demandMultiplier: 1.45,
    revenuePerUnitDailyEur: 3.1,
  },
  {
    id: 'standard',
    nameKey: 'clients.pricing.standard',
    pricePerMillionTokensEur: 1.25,
    priceIndex: 50,
    demandMultiplier: 1.0,
    revenuePerUnitDailyEur: 5.2,
  },
  {
    id: 'premium',
    nameKey: 'clients.pricing.premium',
    pricePerMillionTokensEur: 2.5,
    priceIndex: 82,
    demandMultiplier: 0.62,
    revenuePerUnitDailyEur: 8.6,
  },
] as const;

export const CONTRACT_TEMPLATES: readonly ContractTemplate[] = [
  {
    id: 'contract_pyme_chat',
    clientName: 'Bazar Iberia S.L.',
    tier: 1,
    requiredSpecialty: 'conversational',
    minQuality: 35,
    demandUnits: 70,
    dailyPayoutEur: 420,
    durationDays: 10,
    reputationReward: 3,
    penaltyRate: 0.25,
    maxStrikes: 5,
  },
  {
    id: 'contract_startup_code',
    clientName: 'CodePaella Labs',
    tier: 1,
    requiredSpecialty: 'coding',
    minQuality: 40,
    demandUnits: 85,
    dailyPayoutEur: 560,
    durationDays: 12,
    reputationReward: 4,
    penaltyRate: 0.25,
    maxStrikes: 5,
  },
  {
    id: 'contract_tutor_reason',
    clientName: 'Academia Euclid',
    tier: 1,
    requiredSpecialty: 'reasoning',
    minQuality: 42,
    demandUnits: 75,
    dailyPayoutEur: 510,
    durationDays: 10,
    reputationReward: 4,
    penaltyRate: 0.25,
    maxStrikes: 5,
  },
  {
    id: 'contract_fintech_support',
    clientName: 'PagoRápido Fintech',
    tier: 2,
    requiredSpecialty: 'conversational',
    minQuality: 58,
    demandUnits: 160,
    dailyPayoutEur: 1150,
    durationDays: 15,
    reputationReward: 6,
    penaltyRate: 0.25,
    maxStrikes: 5,
  },
  {
    id: 'contract_devops_copilot',
    clientName: 'NubeRoja Systems',
    tier: 2,
    requiredSpecialty: 'coding',
    minQuality: 62,
    demandUnits: 190,
    dailyPayoutEur: 1450,
    durationDays: 18,
    reputationReward: 7,
    penaltyRate: 0.25,
    maxStrikes: 5,
  },
  {
    id: 'contract_bio_research',
    clientName: 'BioCálculos Europa',
    tier: 2,
    requiredSpecialty: 'reasoning',
    minQuality: 65,
    demandUnits: 180,
    dailyPayoutEur: 1520,
    durationDays: 16,
    reputationReward: 8,
    penaltyRate: 0.25,
    maxStrikes: 5,
  },
  {
    id: 'contract_telco_enterprise',
    clientName: 'TeleFibras Global',
    tier: 3,
    requiredSpecialty: 'conversational',
    minQuality: 74,
    demandUnits: 320,
    dailyPayoutEur: 2800,
    durationDays: 20,
    reputationReward: 10,
    penaltyRate: 0.25,
    maxStrikes: 5,
  },
  {
    id: 'contract_bank_quant',
    clientName: 'Banco Ibérico AI',
    tier: 3,
    requiredSpecialty: 'reasoning',
    minQuality: 78,
    demandUnits: 360,
    dailyPayoutEur: 3400,
    durationDays: 22,
    reputationReward: 12,
    penaltyRate: 0.25,
    maxStrikes: 5,
  },
  {
    id: 'contract_eu_cloud_enterprise',
    clientName: 'EuroNube Sovereign',
    tier: 4,
    requiredSpecialty: 'conversational',
    minQuality: 84,
    demandUnits: 540,
    dailyPayoutEur: 7500,
    durationDays: 25,
    reputationReward: 16,
    penaltyRate: 0.25,
    maxStrikes: 5,
    requiresResearchId: 'data_curated_enterprise',
  },
  {
    id: 'contract_aero_sim_enterprise',
    clientName: 'AeroCálculo Defensa',
    tier: 4,
    requiredSpecialty: 'reasoning',
    minQuality: 88,
    demandUnits: 620,
    dailyPayoutEur: 11200,
    durationDays: 28,
    reputationReward: 20,
    penaltyRate: 0.25,
    maxStrikes: 5,
    requiresResearchId: 'data_curated_enterprise',
  },
] as const;

export const ORGANIC_API_PARAMS = {
  baseDemandPerSharePct: 36,
  qualityDemandScale: 0.015,
  slaPenaltyThreshold: 0.85,
  maxActiveContractsBase: 4,
  offerRefreshDays: 4,
  maxAvailableOffers: 4,
} as const;

const SIZE_MAP = new Map<AIModelSize, ModelSizeConfig>(
  MODEL_SIZE_CONFIGS.map((m) => [m.size, m]),
);

const PRICING_MAP = new Map<ApiPriceTier, ClientPricingTierConfig>(
  API_PRICING_TIERS.map((p) => [p.id, p]),
);

const CONTRACT_MAP = new Map<string, ContractTemplate>(
  CONTRACT_TEMPLATES.map((c) => [c.id, c]),
);

export function getModelSizeConfig(size: AIModelSize): ModelSizeConfig {
  const cfg = SIZE_MAP.get(size);
  if (!cfg) {
    throw new Error(`Unknown model size: ${size}`);
  }
  return cfg;
}

export function getApiPricingTier(tier: ApiPriceTier): ClientPricingTierConfig {
  const cfg = PRICING_MAP.get(tier);
  if (!cfg) {
    throw new Error(`Unknown API pricing tier: ${tier}`);
  }
  return cfg;
}

export function getContractTemplateById(id: string): ContractTemplate | undefined {
  return CONTRACT_MAP.get(id);
}
