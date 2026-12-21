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

describe('Etapa 2 catalogs integrity', () => {
  it('contains 32 unique hardware components including research-gated Gen 2 hardware', () => {
    expect(HARDWARE_COMPONENTS).toHaveLength(32);

    const ids = new Set(HARDWARE_COMPONENTS.map((c) => c.id));
    expect(ids.size).toBe(32);

    const expectedCounts: Record<(typeof COMPONENT_SLOTS)[number], number> = {
      chassis: 3,
      motherboard: 4,
      cpu: 3,
      ram: 3,
      gpu: 6,
      storage: 3,
      psu: 3,
      cooling: 3,
      network: 4,
    };

    for (const slot of COMPONENT_SLOTS) {
      expect(getComponentsBySlot(slot)).toHaveLength(expectedCounts[slot]);
    }

    for (const comp of HARDWARE_COMPONENTS) {
      if (comp.requiresResearchId) {
        expect(getResearchNodeById(comp.requiresResearchId)).toBeDefined();
      }
    }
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

  it('defines 3 facilities (incl. office-c) and 14 placeable objects with valid keys', () => {
    expect(FACILITY_DEFINITIONS).toHaveLength(3);
    expect(FACILITY_DEFINITIONS.map((f) => f.id)).toEqual(['garage', 'nave-b1', 'office-c']);

    expect(PLACEABLE_OBJECTS).toHaveLength(14);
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

  it('defines 5 datasets including exactly 1 free starter dataset', () => {
    expect(DATASETS).toHaveLength(5);
    const freeDatasets = DATASETS.filter((d) => d.priceEur === 0);
    expect(freeDatasets).toHaveLength(1);
    expect(freeDatasets[0].id).toBe('dataset_web_public');
    expect(freeDatasets[0].isFreeStarter).toBe(true);

    for (const ds of DATASETS) {
      expect(hasTranslationKey(ds.nameKey)).toBe(true);
      expect(hasTranslationKey(ds.descriptionKey)).toBe(true);
      expect(ds.quality).toBeGreaterThan(0);
      expect(ds.sizeTb).toBeGreaterThan(0);
    }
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

  it('defines valid model sizes (incl. research-gated 30B), API tiers, and Tier 1-4 contracts', () => {
    expect(MODEL_SIZE_CONFIGS.map((m) => m.size)).toEqual(['1B', '3B', '7B', '13B', '30B']);
    expect(API_PRICING_TIERS.map((p) => p.id)).toEqual(['economy', 'standard', 'premium']);
    expect(CONTRACT_TEMPLATES.some((c) => c.tier === 4)).toBe(true);

    for (const m of MODEL_SIZE_CONFIGS) {
      expect(hasTranslationKey(m.labelKey)).toBe(true);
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

  it('defines 5 research branches with valid prerequisite DAG and positive costs', () => {
    const branches = new Set(RESEARCH_NODES.map((n) => n.branch));
    expect([...branches].sort()).toEqual([...RESEARCH_BRANCHES].sort());
    expect(new Set(RESEARCH_NODES.map((n) => n.id)).size).toBe(RESEARCH_NODES.length);

    for (const node of RESEARCH_NODES) {
      expect(node.costRp).toBeGreaterThan(0);
      expect(node.costEur).toBeGreaterThan(0);
      expect(node.durationDays).toBeGreaterThan(0);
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
    const esKeys = Object.keys(getDictionary('es')).sort();
    const enKeys = Object.keys(getDictionary('en')).sort();
    expect(enKeys).toEqual(esKeys);
  });
});
