import { describe, expect, it } from 'vitest';
import {
  applyAction,
  createInitialGameState,
  economyEngine,
  rivalsEngine,
  softmaxShares,
  stepTicks,
} from '../index';

describe('EconomyEngine and RivalsEngine', () => {
  it('handles component buy/sell, power upgrade, dataset purchase, and nave-b1 unlock', () => {
    let state = createInitialGameState({ seed: 300 });
    const startCash = state.economy.balanceEur;

    // Buy component
    const bought = applyAction(state, {
      type: 'BUY_COMPONENT',
      componentId: 'gpu_vorta_4080',
      quantity: 2,
    });
    expect(bought.ok).toBe(true);
    state = bought.state;
    expect(state.inventory.gpu_vorta_4080).toBe(2);
    expect(state.economy.balanceEur).toBe(startCash - 2300);

    // Sell 1 back at 60%
    const sold = applyAction(state, {
      type: 'SELL_COMPONENT',
      componentId: 'gpu_vorta_4080',
      quantity: 1,
    });
    expect(sold.ok).toBe(true);
    state = sold.state;
    expect(state.inventory.gpu_vorta_4080).toBe(1);
    expect(state.economy.balanceEur).toBe(startCash - 2300 + 1150 * 0.6);

    // Power upgrade on garage: 10 -> 15 kW for €1,800
    const upgraded = applyAction(state, {
      type: 'UPGRADE_FACILITY_POWER',
      facilityId: 'garage',
      upgradeId: 'garage_power_15kw',
    });
    expect(upgraded.ok).toBe(true);
    state = upgraded.state;
    expect(state.facilities.garage.maxPowerKw).toBe(15);

    // Dataset purchase
    const ds = applyAction(state, { type: 'BUY_DATASET', datasetId: 'dataset_open_code' });
    expect(ds.ok).toBe(true);
    state = ds.state;
    expect(state.ownedDatasetIds).toContain('dataset_open_code');

    // Expand to Nave B-1 (€12,000)
    const exp = applyAction(state, { type: 'BUY_FACILITY', facilityId: 'nave-b1' });
    expect(exp.ok).toBe(true);
    state = exp.state;
    expect(state.facilities['nave-b1'].unlocked).toBe(true);
    expect(state.flags.secondFacilityUnlocked).toBe(true);

    // Switch active facility
    const sw = applyAction(state, { type: 'SWITCH_FACILITY', facilityId: 'nave-b1' });
    expect(sw.ok).toBe(true);
    expect(sw.state.activeFacilityId).toBe('nave-b1');
  });

  it('bills electricity daily, charges monthly rent on Day 30, and triggers liquidity crisis', () => {
    let state = createInitialGameState({ seed: 301 });
    // Run 30 days idle (start at tick 48 of day 1 -> first day ends after 96 ticks, then 29*144 ticks)
    const ticksToComplete30Days = (144 - 48) + 29 * 144;
    state = stepTicks(state, ticksToComplete30Days);

    expect(state.clock.day).toBe(31);
    expect(state.economy.financeHistory).toHaveLength(30);
    // Day 30 should include garage rent (1200) + connectivity (120) = 1320
    const day30 = state.economy.financeHistory[29];
    expect(day30.rentCostEur).toBe(1320);
    expect(day30.electricityCostEur).toBeGreaterThan(0);

    // Liquidity crisis flag triggers below -5000
    state = {
      ...state,
      economy: { ...state.economy, balanceEur: -6000 },
    };
    state = economyEngine.closeDayEconomy(state);
    expect(state.flags.liquidityCrisisActive).toBe(true);
    expect(state.notifications.some((n) => n.code === 'notif.liquidityCrisis')).toBe(true);
  });

  it('computes rival softmax shares summing to exactly 100% and executes launches', () => {
    const shares = softmaxShares([80, 75, 72, 68, 65, 60, 52], 9);
    const total = shares.reduce((a, b) => a + b, 0);
    expect(Math.abs(total - 100)).toBeLessThan(0.001);

    let state = createInitialGameState({ seed: 302 });
    // Force a rival launch on next daily step
    state = {
      ...state,
      rivals: state.rivals.map((r, i) => (i === 0 ? { ...r, launchCountdownDays: 1 } : r)),
    };
    const oldQuality = state.rivals[0].quality;
    const oldModel = state.rivals[0].modelName;

    state = rivalsEngine.stepRivalsDaily(state);
    expect(state.rivals[0].quality).toBeGreaterThan(oldQuality);
    expect(state.rivals[0].modelName).not.toBe(oldModel);
    expect(state.notifications.some((n) => n.code === 'notif.rivalLaunch')).toBe(true);

    const sum =
      state.playerMarketSharePct +
      state.rivals.reduce((acc, r) => acc + r.marketSharePct, 0);
    expect(Math.abs(sum - 100)).toBeLessThan(0.001);
  });
});
