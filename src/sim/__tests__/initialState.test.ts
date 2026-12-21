import { describe, expect, it } from 'vitest';
import { getFacilityDefById } from '@/data/facilities';
import {
  SIM_CONSTANTS,
  SIM_SCHEMA_VERSION,
  createInitialGameState,
  createRngState,
  nextRandom,
} from '../index';

describe('initialState and deterministic RNG', () => {
  it('starts on Day 1 at 08:00 with €25,000 in Garaje Alquilado', () => {
    const state = createInitialGameState({ seed: 999 });
    const garageDef = getFacilityDefById('garage');

    expect(state.schemaVersion).toBe(SIM_SCHEMA_VERSION);
    expect(state.clock.day).toBe(1);
    expect(state.clock.tickInDay).toBe(SIM_CONSTANTS.STARTING_DAY_TICK);
    expect(state.economy.balanceEur).toBe(25000);
    expect(state.activeFacilityId).toBe('garage');

    expect(garageDef.areaSqm).toBe(60);
    expect(garageDef.gridWidth).toBe(8);
    expect(garageDef.gridHeight).toBe(8);
    expect(garageDef.monthlyRentEur).toBe(1200);
    expect(state.facilities.garage.maxPowerKw).toBe(10);
    expect(state.facilities.garage.unlocked).toBe(true);
    expect(state.facilities['nave-b1'].unlocked).toBe(false);
  });

  it('pre-populates starter workbench, founder desk, panel, dataset, offers, and rivals', () => {
    const state = createInitialGameState({ seed: 999 });

    expect(state.racks).toHaveLength(1);
    expect(state.racks[0].objectType).toBe('workbench_rack');
    expect(state.racks[0].capacityU).toBe(4);

    const garageTypes = state.facilities.garage.gridItems.map((i) => i.objectType);
    expect(garageTypes).toContain('workbench_rack');
    expect(garageTypes).toContain('founder_desk');
    expect(garageTypes).toContain('electrical_panel');
    expect(garageTypes).toContain('garage_door');

    expect(state.ownedDatasetIds).toEqual(['dataset_web_public']);
    expect(state.availableOffers.length).toBeGreaterThanOrEqual(3);
    expect(state.rivals).toHaveLength(6);

    const rivalSum = state.rivals.reduce((acc, r) => acc + r.marketSharePct, 0);
    expect(rivalSum).toBe(100);
  });

  it('is purely JSON-serializable and deterministic for the same seed', () => {
    const a = createInitialGameState({ seed: 4242 });
    const b = createInitialGameState({ seed: 4242 });

    expect(a).toEqual(b);
    expect(JSON.parse(JSON.stringify(a))).toEqual(a);

    const r1 = nextRandom(createRngState(7));
    const r2 = nextRandom(createRngState(7));
    expect(r1).toEqual(r2);
    expect(r1.value).toBeGreaterThanOrEqual(0);
    expect(r1.value).toBeLessThan(1);
  });
});
