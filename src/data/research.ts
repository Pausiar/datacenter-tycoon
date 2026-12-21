import type { ResearchBranch, ResearchNodeDef } from '@/sim/types';

export const RESEARCH_NODES: readonly ResearchNodeDef[] = [
  // Branch 1: hardware (3 nodes)
  {
    id: 'hw_pcie5_backplane',
    branch: 'hardware',
    tier: 1,
    nameKey: 'research.hw_pcie5_backplane.name',
    descriptionKey: 'research.hw_pcie5_backplane.desc',
    prereqIds: [],
    costRp: 30,
    costEur: 3000,
    durationDays: 3,
    effects: [
      { kind: 'unlock_component', targetId: 'gpu_compucore_h900' },
      { kind: 'unlock_component', targetId: 'mb_xserver_gen2_4u' },
    ],
  },
  {
    id: 'hw_ecc_turbo',
    branch: 'hardware',
    tier: 2,
    nameKey: 'research.hw_ecc_turbo.name',
    descriptionKey: 'research.hw_ecc_turbo.desc',
    prereqIds: ['hw_pcie5_backplane'],
    costRp: 45,
    costEur: 4500,
    durationDays: 4,
    effects: [
      { kind: 'idle_power_mult', value: 0.9 },
      { kind: 'io_speed_mult', value: 1.1 },
    ],
  },
  {
    id: 'hw_rack_42u',
    branch: 'hardware',
    tier: 3,
    nameKey: 'research.hw_rack_42u.name',
    descriptionKey: 'research.hw_rack_42u.desc',
    prereqIds: ['hw_ecc_turbo'],
    costRp: 60,
    costEur: 6000,
    durationDays: 5,
    effects: [{ kind: 'unlock_object', targetId: 'rack_42u' }],
  },

  // Branch 2: ai_architecture (3 nodes)
  {
    id: 'ai_flash_attention',
    branch: 'ai_architecture',
    tier: 1,
    nameKey: 'research.ai_flash_attention.name',
    descriptionKey: 'research.ai_flash_attention.desc',
    prereqIds: [],
    costRp: 25,
    costEur: 2500,
    durationDays: 3,
    effects: [
      { kind: 'training_vram_mult', value: 0.82 },
      { kind: 'training_speed_mult', value: 1.15 },
    ],
  },
  {
    id: 'ai_moe_arch',
    branch: 'ai_architecture',
    tier: 2,
    nameKey: 'research.ai_moe_arch.name',
    descriptionKey: 'research.ai_moe_arch.desc',
    prereqIds: ['ai_flash_attention'],
    costRp: 55,
    costEur: 6500,
    durationDays: 5,
    effects: [
      { kind: 'model_base_quality_bonus', value: 4 },
      { kind: 'inference_efficiency_mult', value: 1.2 },
    ],
  },
  {
    id: 'ai_distributed_30b',
    branch: 'ai_architecture',
    tier: 3,
    nameKey: 'research.ai_distributed_30b.name',
    descriptionKey: 'research.ai_distributed_30b.desc',
    prereqIds: ['ai_moe_arch'],
    costRp: 90,
    costEur: 12000,
    durationDays: 6,
    effects: [{ kind: 'unlock_model_size', targetId: '30B' }],
  },

  // Branch 3: cooling_power (3 nodes)
  {
    id: 'cool_aisle_containment',
    branch: 'cooling_power',
    tier: 1,
    nameKey: 'research.cool_aisle_containment.name',
    descriptionKey: 'research.cool_aisle_containment.desc',
    prereqIds: [],
    costRp: 30,
    costEur: 3500,
    durationDays: 3,
    effects: [
      { kind: 'pue_bonus', value: -0.06 },
      { kind: 'hvac_capacity_mult', value: 1.15 },
    ],
  },
  {
    id: 'power_smart_ups',
    branch: 'cooling_power',
    tier: 2,
    nameKey: 'research.power_smart_ups.name',
    descriptionKey: 'research.power_smart_ups.desc',
    prereqIds: ['cool_aisle_containment'],
    costRp: 45,
    costEur: 4500,
    durationDays: 4,
    effects: [
      { kind: 'unlock_object', targetId: 'ups_industrial' },
      { kind: 'electricity_rate_mult', value: 0.94 },
    ],
  },
  {
    id: 'cool_liquid_rack',
    branch: 'cooling_power',
    tier: 3,
    nameKey: 'research.cool_liquid_rack.name',
    descriptionKey: 'research.cool_liquid_rack.desc',
    prereqIds: ['power_smart_ups'],
    costRp: 75,
    costEur: 9500,
    durationDays: 5,
    effects: [
      { kind: 'unlock_object', targetId: 'liquid_cooling_unit' },
      { kind: 'thermal_throttle_threshold_bonus_c', value: 3 },
    ],
  },

  // Branch 4: networking_data (3 nodes)
  {
    id: 'net_optical_400g',
    branch: 'networking_data',
    tier: 1,
    nameKey: 'research.net_optical_400g.name',
    descriptionKey: 'research.net_optical_400g.desc',
    prereqIds: [],
    costRp: 40,
    costEur: 4500,
    durationDays: 3,
    effects: [
      { kind: 'unlock_component', targetId: 'nic_netpulse_400g' },
      { kind: 'multi_server_training_speed_mult', value: 1.12 },
    ],
  },
  {
    id: 'data_synthetic_gen',
    branch: 'networking_data',
    tier: 2,
    nameKey: 'research.data_synthetic_gen.name',
    descriptionKey: 'research.data_synthetic_gen.desc',
    prereqIds: ['net_optical_400g'],
    costRp: 65,
    costEur: 7500,
    durationDays: 5,
    effects: [
      { kind: 'unlock_action', targetId: 'GENERATE_SYNTHETIC_DATASET' },
      { kind: 'dataset_quality_mult', value: 1.05 },
    ],
  },
  {
    id: 'data_curated_enterprise',
    branch: 'networking_data',
    tier: 3,
    nameKey: 'research.data_curated_enterprise.name',
    descriptionKey: 'research.data_curated_enterprise.desc',
    prereqIds: ['data_synthetic_gen'],
    costRp: 80,
    costEur: 10000,
    durationDays: 5,
    effects: [{ kind: 'unlock_contract_tier', value: 4 }],
  },

  // Branch 5: automation (4 nodes — all explicitly referenced in Etapa 2 plan §3.1/§3.2/§4.2/§5.3/§7.1)
  {
    id: 'auto_batch_assembly',
    branch: 'automation',
    tier: 1,
    nameKey: 'research.auto_batch_assembly.name',
    descriptionKey: 'research.auto_batch_assembly.desc',
    prereqIds: [],
    costRp: 30,
    costEur: 3000,
    durationDays: 3,
    effects: [
      { kind: 'unlock_action', targetId: 'ENQUEUE_AUTO_BUILD' },
      { kind: 'bulk_component_discount', value: 0.08 },
    ],
  },
  {
    id: 'auto_predictive_maint',
    branch: 'automation',
    tier: 2,
    nameKey: 'research.auto_predictive_maint.name',
    descriptionKey: 'research.auto_predictive_maint.desc',
    prereqIds: ['auto_batch_assembly'],
    costRp: 50,
    costEur: 5500,
    durationDays: 4,
    effects: [{ kind: 'wear_rate_mult', value: 0.75 }],
  },
  {
    id: 'auto_cyber_soc',
    branch: 'automation',
    tier: 2,
    nameKey: 'research.auto_cyber_soc.name',
    descriptionKey: 'research.auto_cyber_soc.desc',
    prereqIds: ['auto_batch_assembly'],
    costRp: 50,
    costEur: 5000,
    durationDays: 4,
    effects: [{ kind: 'cyber_attack_mitigation', value: 0.7 }],
  },
  {
    id: 'auto_parallel_rd',
    branch: 'automation',
    tier: 3,
    nameKey: 'research.auto_parallel_rd.name',
    descriptionKey: 'research.auto_parallel_rd.desc',
    prereqIds: ['auto_predictive_maint'],
    costRp: 85,
    costEur: 10000,
    durationDays: 6,
    effects: [{ kind: 'parallel_research_slots', value: 2 }],
  },
] as const;

const RESEARCH_NODE_MAP = new Map<string, ResearchNodeDef>(
  RESEARCH_NODES.map((n) => [n.id, n]),
);

export function getResearchNodeById(id: string | null | undefined): ResearchNodeDef | undefined {
  if (!id) return undefined;
  return RESEARCH_NODE_MAP.get(id);
}

export function getResearchNodesByBranch(branch: ResearchBranch): ResearchNodeDef[] {
  return RESEARCH_NODES.filter((n) => n.branch === branch);
}
