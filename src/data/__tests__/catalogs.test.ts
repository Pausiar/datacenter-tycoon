import { describe, expect, it } from 'vitest';
import {
  API_PRICING_TIERS,
  CONTRACT_TEMPLATES,
  DATASETS,
  FACILITY_DEFINITIONS,
  HARDWARE_COMPONENTS,
  MODEL_SIZE_CONFIGS,
  PLACEABLE_OBJECTS,
  RIVAL_DEFINITIONS,
  getComponentsBySlot,
} from '@/data';
import { COMPONENT_SLOTS } from '@/sim/types';
import { getDictionary, hasTranslationKey } from '@/i18n';

describe('Etapa 1 catalogs integrity', () => {
  it('contains exactly 29 unique hardware components across the 9 slots', () => {
    expect(HARDWARE_COMPONENTS).toHaveLength(29);

    const ids = new Set(HARDWARE_COMPONENTS.map((c) => c.id));
    expect(ids.size).toBe(29);

    const expectedCounts: Record<(typeof COMPONENT_SLOTS)[number], number> = {
      chassis: 3,
      motherboard: 3,
      cpu: 3,
      ram: 3,
      gpu: 5,
      storage: 3,
      psu: 3,
      cooling: 3,
      network: 3,
    };

    for (const slot of COMPONENT_SLOTS) {
      expect(getComponentsBySlot(slot)).toHaveLength(expectedCounts[slot]);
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

  it('defines 2 facilities and 6 placeable objects with valid keys', () => {
    expect(FACILITY_DEFINITIONS).toHaveLength(2);
    expect(FACILITY_DEFINITIONS.map((f) => f.id)).toEqual(['garage', 'nave-b1']);

    expect(PLACEABLE_OBJECTS).toHaveLength(6);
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

  it('defines the 6 canonical rivals with initial market share summing to 100%', () => {
    expect(RIVAL_DEFINITIONS).toHaveLength(6);
    expect(RIVAL_DEFINITIONS.map((r) => r.name)).toEqual([
      'OpenAjo',
      'ClaudIA',
      'Geminito',
      'MicroSofá',
      'MetaMente',
      'Antropicón',
    ]);
    const totalShare = RIVAL_DEFINITIONS.reduce(
      (sum, r) => sum + r.initialMarketSharePct,
      0,
    );
    expect(totalShare).toBe(100);
  });

  it('defines valid model sizes, API pricing tiers, and contract templates', () => {
    expect(MODEL_SIZE_CONFIGS.map((m) => m.size)).toEqual(['1B', '3B', '7B', '13B']);
    expect(API_PRICING_TIERS.map((p) => p.id)).toEqual(['economy', 'standard', 'premium']);
    expect(CONTRACT_TEMPLATES.length).toBeGreaterThanOrEqual(6);

    for (const m of MODEL_SIZE_CONFIGS) {
      expect(hasTranslationKey(m.labelKey)).toBe(true);
    }
    for (const p of API_PRICING_TIERS) {
      expect(hasTranslationKey(p.nameKey)).toBe(true);
    }
  });

  it('maintains exact translation key parity between es and en dictionaries', () => {
    const esKeys = Object.keys(getDictionary('es')).sort();
    const enKeys = Object.keys(getDictionary('en')).sort();
    expect(enKeys).toEqual(esKeys);
  });
});
