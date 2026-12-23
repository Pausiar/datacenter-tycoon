import { describe, expect, it } from 'vitest';
import {
  API_PRICING_TIERS,
  CONTRACT_TEMPLATES,
  DATASETS,
  EMPLOYEE_ROLE_DEFS,
  EMPLOYEE_SENIORITY_DEFS,
  EVENTS_DEFAULTS,
  FACILITY_DEFINITIONS,
  GAME_EVENT_DEFS,
  HARDWARE_COMPONENTS,
  MODEL_SIZE_CONFIGS,
  PLACEABLE_OBJECTS,
  LOAN_OFFERS,
  RESEARCH_NODES,
  RIVAL_DEFINITIONS,
  getComponentsBySlot,
  getResearchNodeById,
} from '@/data';
import { COMPONENT_SLOTS, EMPLOYEE_ROLES, EMPLOYEE_SENIORITIES, RESEARCH_BRANCHES } from '@/sim/types';
import { getDictionary, hasTranslationKey } from '@/i18n';

const NEW_COMPONENT_IDS = [
  'chassis_rack_1u',
  'chassis_rack_6u',
  'chassis_pod_8u_sxm',
  'mb_xserver_blade_1u',
  'mb_xserver_sp7_6u',
  'mb_xserver_sxm_8u',
  'cpu_vertex_9950',
  'cpu_xeonix_sp7_128',
  'cpu_xeonix_sxm_192',
  'ram_hyperbit_128_ddr5',
  'ram_hyperbit_512_ecc',
  'ram_hyperbit_1tb_hbm',
  'gpu_vorta_4060',
  'gpu_compucore_l40s',
  'gpu_compucore_h200',
  'gpu_compucore_b100',
  'gpu_compucore_b200_sxm',
  'ssd_flashvolt_16tb_gen5',
  'ssd_flashvolt_64tb_array',
  'psu_voltcore_4000_ti',
  'psu_voltcore_8000_dc',
  'cool_cryoflow_cdu',
  'cool_cryoflow_immersion',
  'nic_netpulse_800g',
  'nic_netpulse_1600g',
] as const;

describe('Etapa 2 catalogs integrity', () => {
  it('contains 57 unique hardware components including v0.4 T1–T5 parts', () => {
    expect(HARDWARE_COMPONENTS).toHaveLength(57);

    const ids = new Set(HARDWARE_COMPONENTS.map((c) => c.id));
    expect(ids.size).toBe(57);

    const expectedCounts: Record<(typeof COMPONENT_SLOTS)[number], number> = {
      chassis: 6,
      motherboard: 7,
      cpu: 6,
      ram: 6,
      gpu: 11,
      storage: 5,
      psu: 5,
      cooling: 5,
      network: 6,
    };

    for (const slot of COMPONENT_SLOTS) {
      expect(getComponentsBySlot(slot)).toHaveLength(expectedCounts[slot]);
    }

    for (const id of NEW_COMPONENT_IDS) {
      expect(ids.has(id)).toBe(true);
      expect(hasTranslationKey(`component.${id}.name`)).toBe(true);
    }

    for (const comp of HARDWARE_COMPONENTS) {
      if (comp.requiresResearchId) {
        expect(getResearchNodeById(comp.requiresResearchId)).toBeDefined();
      }
      expect(comp.tier).toBeGreaterThanOrEqual(1);
      expect(comp.tier).toBeLessThanOrEqual(5);
    }

    expect(HARDWARE_COMPONENTS.find((c) => c.id === 'chassis_rack_4u')?.requiresResearchId).toBe(
      'hw_rack_architecture',
    );
    expect(HARDWARE_COMPONENTS.find((c) => c.id === 'cool_cryoflow_liquid')?.coolingKind).toBe(
      'liquid',
    );
    expect(HARDWARE_COMPONENTS.find((c) => c.id === 'chassis_pod_8u_sxm')?.requiresLiquidCooling).toBe(
      true,
    );
    expect(HARDWARE_COMPONENTS.find((c) => c.id === 'gpu_compucore_b200_sxm')?.requiresLiquidCooling).toBe(
      true,
    );
  });

  it('keeps VRAM exclusively as a GPU attribute', () => {
    for (const comp of HARDWARE_COMPONENTS) {
      if (comp.slot === 'gpu') {
        expect(comp.vramGb).toBeGreaterThan(0);
        expect(comp.tflopsFp16).toBeGreaterThan(0);
      } else {
        expect(comp.vramGb).toBeUndefined();
      }
      expect(comp.priceEur).toBeGreaterThan(0);
      expect(comp.loadWatts).toBeGreaterThanOrEqual(comp.idleWatts);
    }
  });

  it('defines 5 facilities (incl. metro-dc & campus-hq) and 17 placeable objects with valid keys', () => {
    expect(FACILITY_DEFINITIONS).toHaveLength(5);
    expect(FACILITY_DEFINITIONS.map((f) => f.id)).toEqual([
      'garage',
      'nave-b1',
      'office-c',
      'metro-dc',
      'campus-hq',
    ]);

    const metro = FACILITY_DEFINITIONS.find((f) => f.id === 'metro-dc')!;
    expect(metro.gridWidth).toBe(16);
    expect(metro.gridHeight).toBe(14);
    expect(metro.theme).toBe('colocation');
    expect(metro.tier).toBe(4);
    expect(metro.maxContractsBonus).toBe(6);
    expect(metro.purchaseCostEur).toBe(125000);

    const campus = FACILITY_DEFINITIONS.find((f) => f.id === 'campus-hq')!;
    expect(campus.gridWidth).toBe(18);
    expect(campus.gridHeight).toBe(16);
    expect(campus.theme).toBe('hyperscale');
    expect(campus.tier).toBe(5);
    expect(campus.maxContractsBonus).toBe(8);

    expect(FACILITY_DEFINITIONS.find((f) => f.id === 'garage')?.maxContractsBonus).toBe(0);
    expect(FACILITY_DEFINITIONS.find((f) => f.id === 'nave-b1')?.areaSqm).toBe(140);
    expect(FACILITY_DEFINITIONS.find((f) => f.id === 'office-c')?.purchaseCostEur).toBe(38000);

    expect(PLACEABLE_OBJECTS).toHaveLength(17);
    expect(PLACEABLE_OBJECTS.map((p) => p.id)).toEqual(
      expect.arrayContaining(['rack_48u_hd', 'cdu_cooling_unit', 'ups_megawatt_bank']),
    );
    for (const f of FACILITY_DEFINITIONS) {
      expect(hasTranslationKey(f.nameKey)).toBe(true);
      expect(hasTranslationKey(f.descriptionKey)).toBe(true);
      for (const up of f.powerUpgrades) {
        expect(hasTranslationKey(up.nameKey)).toBe(true);
      }
    }
    for (const p of PLACEABLE_OBJECTS) {
      expect(hasTranslationKey(p.nameKey)).toBe(true);
      expect(hasTranslationKey(p.descriptionKey)).toBe(true);
      if (p.requiresResearchId) {
        expect(getResearchNodeById(p.requiresResearchId)).toBeDefined();
      }
    }

    expect(LOAN_OFFERS).toHaveLength(3);
    expect(new Set(LOAN_OFFERS.map((l) => l.id)).size).toBe(3);
    for (const loan of LOAN_OFFERS) {
      expect(hasTranslationKey(loan.nameKey)).toBe(true);
      expect(hasTranslationKey(loan.descriptionKey)).toBe(true);
      expect(loan.principalEur).toBeGreaterThan(0);
      expect(loan.interestRate).toBeGreaterThan(0);
      expect(loan.termDays).toBeGreaterThan(0);
    }
  });

  it('defines 12 datasets including exactly 1 free starter dataset', () => {
    expect(DATASETS).toHaveLength(12);
    const freeDatasets = DATASETS.filter((d) => d.priceEur === 0);
    expect(freeDatasets).toHaveLength(1);
    expect(freeDatasets[0].id).toBe('dataset_web_public');
    expect(freeDatasets[0].isFreeStarter).toBe(true);

    for (const ds of DATASETS) {
      expect(hasTranslationKey(ds.nameKey)).toBe(true);
      expect(hasTranslationKey(ds.descriptionKey)).toBe(true);
      expect(ds.quality).toBeGreaterThan(0);
      expect(ds.sizeTb).toBeGreaterThan(0);
      if (ds.requiresResearchId) {
        expect(getResearchNodeById(ds.requiresResearchId)).toBeDefined();
      }
    }

    expect(DATASETS.find((d) => d.id === 'dataset_frontier_rl_traces')?.priceEur).toBe(135000);
  });

  it('defines the 6 canonical rivals with distinct colors excluding player #22C55E', () => {
    expect(RIVAL_DEFINITIONS).toHaveLength(6);
    expect(RIVAL_DEFINITIONS.map((r) => r.name)).toEqual([
      'OpenAjo',
      'ClaudIA',
      'Geminito',
      'MicroSofá',
      'MetaMente',
      'Antropicón',
    ]);
    const colors = RIVAL_DEFINITIONS.map((r) => r.color.toUpperCase());
    expect(new Set(colors).size).toBe(6);
    expect(colors).not.toContain('#22C55E');

    const totalShare = RIVAL_DEFINITIONS.reduce(
      (sum, r) => sum + r.initialMarketSharePct,
      0,
    );
    expect(totalShare).toBe(100);
  });

  it('defines valid model sizes (incl. 70B/120B), API tiers, and Tier 1-6 contracts', () => {
    expect(MODEL_SIZE_CONFIGS.map((m) => m.size)).toEqual([
      '1B',
      '3B',
      '7B',
      '13B',
      '30B',
      '70B',
      '120B',
    ]);
    expect(MODEL_SIZE_CONFIGS.find((m) => m.size === '1B')?.inferenceVramGb).toBe(4);
    expect(MODEL_SIZE_CONFIGS.find((m) => m.size === '70B')?.inferenceVramGb).toBe(140);
    expect(MODEL_SIZE_CONFIGS.find((m) => m.size === '120B')?.minVramGb).toBe(768);
    expect(API_PRICING_TIERS.map((p) => p.id)).toEqual(['economy', 'standard', 'premium']);
    expect(CONTRACT_TEMPLATES.some((c) => c.tier === 4)).toBe(true);
    expect(CONTRACT_TEMPLATES.some((c) => c.tier === 5)).toBe(true);
    expect(CONTRACT_TEMPLATES.some((c) => c.tier === 6)).toBe(true);
    expect(CONTRACT_TEMPLATES.map((c) => c.id)).toEqual(
      expect.arrayContaining([
        'contract_global_codex_t5',
        'contract_med_diagnostics_t5',
        'contract_sovereign_grid_t6',
        'contract_hyperscale_agent_t6',
      ]),
    );

    for (const m of MODEL_SIZE_CONFIGS) {
      expect(hasTranslationKey(m.labelKey)).toBe(true);
      expect(m.inferenceVramGb).toBeGreaterThan(0);
      if (m.requiresResearchId) {
        expect(getResearchNodeById(m.requiresResearchId)).toBeDefined();
      }
    }
    for (const p of API_PRICING_TIERS) {
      expect(hasTranslationKey(p.nameKey)).toBe(true);
    }
  });

  it('defines 6 employee roles and 4 seniorities with valid salary ranges', () => {
    expect(EMPLOYEE_ROLE_DEFS.map((r) => r.id)).toEqual([...EMPLOYEE_ROLES]);
    expect(EMPLOYEE_SENIORITY_DEFS.map((s) => s.id)).toEqual([...EMPLOYEE_SENIORITIES]);

    for (const role of EMPLOYEE_ROLE_DEFS) {
      expect(role.baseSalaryMaxEur).toBeGreaterThan(role.baseSalaryMinEur);
    }
  });

  it('defines 5 research branches with ~33 nodes, valid prerequisite DAG and positive costs', () => {
    const branches = new Set(RESEARCH_NODES.map((n) => n.branch));
    expect([...branches].sort()).toEqual([...RESEARCH_BRANCHES].sort());
    expect(RESEARCH_NODES).toHaveLength(33);
    expect(new Set(RESEARCH_NODES.map((n) => n.id)).size).toBe(RESEARCH_NODES.length);

    expect(getResearchNodeById('hw_pcie5_backplane')?.prereqIds).toEqual([]);
    expect(getResearchNodeById('hw_ecc_turbo')?.prereqIds).toEqual(['hw_pcie5_backplane']);
    expect(getResearchNodeById('hw_rack_42u')?.prereqIds).toEqual(['hw_ecc_turbo']);

    for (const node of RESEARCH_NODES) {
      expect(node.costRp).toBeGreaterThan(0);
      expect(node.costEur).toBeGreaterThan(0);
      expect(node.durationDays).toBeGreaterThan(0);
      expect(node.tier).toBeGreaterThanOrEqual(1);
      expect(node.tier).toBeLessThanOrEqual(5);
      expect(hasTranslationKey(node.nameKey)).toBe(true);
      expect(hasTranslationKey(node.descriptionKey)).toBe(true);
      for (const prereq of node.prereqIds) {
        const prereqNode = getResearchNodeById(prereq);
        expect(prereqNode).toBeDefined();
        expect(prereqNode!.tier).toBeLessThanOrEqual(node.tier);
      }
    }
  });

  it('defines 8 event archetypes with moderate defaults and 5-day grace period', () => {
    expect(GAME_EVENT_DEFS).toHaveLength(8);
    expect(EVENTS_DEFAULTS.enabledByDefault).toBe(true);
    expect(EVENTS_DEFAULTS.gracePeriodDays).toBe(5);
    expect(new Set(GAME_EVENT_DEFS.map((e) => e.kind)).size).toBe(8);

    for (const ev of GAME_EVENT_DEFS) {
      expect(ev.weight).toBeGreaterThan(0);
      expect(ev.maxDurationTicks).toBeGreaterThanOrEqual(ev.minDurationTicks);
      expect(ev.choices.length).toBeGreaterThanOrEqual(2);
    }
  });

  it('maintains exact translation key parity between es and en dictionaries', () => {
    const esDict = getDictionary('es');
    const enDict = getDictionary('en');
    const esKeys = Object.keys(esDict).sort();
    const enKeys = Object.keys(enDict).sort();
    expect(enKeys).toEqual(esKeys);
    for (const key of esKeys) {
      expect(esDict[key as keyof typeof esDict].trim().length).toBeGreaterThan(0);
      expect(enDict[key as keyof typeof enDict].trim().length).toBeGreaterThan(0);
    }
  });
});
