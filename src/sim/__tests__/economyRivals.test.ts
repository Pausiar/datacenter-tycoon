import { describe, expect, it } from 'vitest';
import { getComponentById } from '@/data/components';
import { getDatasetById } from '@/data/datasets';
import { getFacilityDefById } from '@/data/facilities';
import {
  applyAction,
  createInitialGameState,
  economyEngine,
  rivalsEngine,
  softmaxShares,
  stepTicks,
} from '../index';
import { getEffectiveComponentPrice, getEffectiveDatasetPrice } from '../availability';
import { buyComponent, buyDataset, buyFacility, closeDayEconomy } from '../economy';
import { spawnEvent } from '../events';
import type { ServerBuildSpec, ServerInstance } from '../types';

const TOWER_SPEC: ServerBuildSpec = {
  chassisId: 'chassis_tower_dev',
  motherboardId: 'mb_xserver_m100',
  cpuId: 'cpu_vertex_7600',
  cpuCount: 1,
  ramId: 'ram_hyperbit_64',
  ramCount: 1,
  gpuId: 'gpu_vorta_4080',
  gpuCount: 1,
  storageId: 'ssd_flashvolt_2tb',
  storageCount: 1,
  psuId: 'psu_voltcore_850',
  psuCount: 1,
  coolingId: 'cool_cryoflow_air',
  networkId: null,
};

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

  it('unlocks metro-dc and campus-hq with dedicated flags and catalog purchase costs', () => {
    let state = createInitialGameState({ seed: 303 });
    state = { ...state, economy: { ...state.economy, balanceEur: 600000 } };

    const metro = buyFacility(state, 'metro-dc');
    expect(metro.ok).toBe(true);
    state = metro.state;
    expect(state.facilities['metro-dc'].unlocked).toBe(true);
    expect(state.flags.metroDcUnlocked).toBe(true);
    expect(state.economy.balanceEur).toBe(600000 - getFacilityDefById('metro-dc').purchaseCostEur);

    const campus = applyAction(state, { type: 'BUY_FACILITY', facilityId: 'campus-hq' });
    expect(campus.ok).toBe(true);
    expect(campus.state.facilities['campus-hq'].unlocked).toBe(true);
    expect(campus.state.flags.campusHqUnlocked).toBe(true);
    expect(campus.state.flags.metroDcUnlocked).toBe(true);

    const upgrade = applyAction(campus.state, {
      type: 'UPGRADE_FACILITY_POWER',
      facilityId: 'metro-dc',
      upgradeId: 'metro_dc_power_480kw',
    });
    expect(upgrade.ok).toBe(true);
    expect(upgrade.state.facilities['metro-dc'].maxPowerKw).toBe(480);
  });

  it('prices shop buys with shared effective GPU shortage, bulk discount, and dataset helpers', () => {
    let state = createInitialGameState({ seed: 304 });
    state = { ...state, economy: { ...state.economy, balanceEur: 50000 } };
    const gpu = getComponentById('gpu_vorta_4080')!;
    const dataset = getDatasetById('dataset_open_code')!;

    state = spawnEvent(state, 'gpu_shortage');
    const shortagePrice = getEffectiveComponentPrice(state, gpu);
    expect(shortagePrice).toBeCloseTo(1150 * 1.35, 2);
    const bought = buyComponent(state, gpu.id, 2);
    expect(bought.ok).toBe(true);
    expect(bought.state.economy.balanceEur).toBeCloseTo(state.economy.balanceEur - shortagePrice * 2, 2);

    const discounted = {
      ...bought.state,
      research: { ...bought.state.research, unlockedNodeIds: ['auto_batch_assembly'] },
    };
    const bulkPrice = getEffectiveComponentPrice(discounted, gpu);
    expect(bulkPrice).toBeCloseTo(Math.round(1150 * 1.35 * 0.92 * 100) / 100, 2);

    expect(buyDataset(state, 'dataset_multilingual_corpus').errorCode).toBe('error.researchLocked');
    const unlocked = {
      ...state,
      research: { ...state.research, unlockedNodeIds: ['data_global_pipelines'] },
    };
    const multilingual = getDatasetById('dataset_multilingual_corpus')!;
    const dsPrice = getEffectiveDatasetPrice(unlocked, multilingual);
    const boughtDs = buyDataset(unlocked, multilingual.id);
    expect(boughtDs.ok).toBe(true);
    expect(boughtDs.state.economy.balanceEur).toBeCloseTo(unlocked.economy.balanceEur - dsPrice, 2);
    expect(getEffectiveDatasetPrice(state, dataset)).toBe(dataset.priceEur);
  });

  it('adds gentle T4 GPU preventative maintenance without changing idle garage OpEx', () => {
    const base = createInitialGameState({ seed: 305 });
    const idle = closeDayEconomy(base);
    expect(idle.economy.lastDaySummary?.maintenanceCostEur).toBe(0);

    const assembled = applyAction(
      { ...base, economy: { ...base.economy, balanceEur: 40000 } },
      {
        type: 'ASSEMBLE_SERVER',
        name: 'T1-Box',
        spec: TOWER_SPEC,
        rackId: 'rack_1',
        facilityId: 'garage',
        buyMissingParts: true,
      },
    );
    expect(assembled.ok).toBe(true);
    const t1Day = closeDayEconomy(assembled.state);
    const t1Maint = t1Day.economy.lastDaySummary?.maintenanceCostEur ?? 0;
    expect(t1Maint).toBeCloseTo(
      assembled.state.servers[0].stats.buildCostEur * assembled.state.economy.maintenanceDailyRate,
      2,
    );

    const t4Gpu = getComponentById('gpu_compucore_h200')!;
    const t4Server: ServerInstance = {
      ...assembled.state.servers[0],
      spec: { ...assembled.state.servers[0].spec, gpuId: t4Gpu.id, gpuCount: 1 },
    };
    const t4State = { ...assembled.state, servers: [t4Server] };
    const t4Day = closeDayEconomy(t4State);
    const t4Maint = t4Day.economy.lastDaySummary?.maintenanceCostEur ?? 0;
    expect(t4Maint).toBeGreaterThan(t1Maint);
    expect(t4Maint).toBeCloseTo(
      t4Server.stats.buildCostEur * t4State.economy.maintenanceDailyRate +
        t4Gpu.priceEur * 0.0004,
      2,
    );
  });
});
