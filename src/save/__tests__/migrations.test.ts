import { describe, expect, it } from 'vitest';
import { RIVAL_DEFINITIONS } from '@/data/rivals';
import { stepTicks } from '@/sim/engine';
import { APP_VERSION, SCHEMA_VERSION, migrateSaveEnvelope } from '../migrations';
import { importSaveJson } from '../storage';

function buildRealisticV1Save() {
  return {
    schemaVersion: 1,
    appVersion: '0.1.0',
    savedAtIso: '2026-12-20T12:00:00.000Z',
    state: {
      schemaVersion: 1,
      companyName: 'Iberia AI Garage',
      locale: 'es',
      rng: { seed: 777 },
      clock: {
        day: 9,
        tickInDay: 72,
        totalTicks: 1224,
        minutesPerTick: 10,
      },
      activeFacilityId: 'garage',
      facilities: {
        garage: {
          id: 'garage',
          unlocked: true,
          purchasedAtDay: 1,
          maxPowerKw: 15,
          appliedUpgradeIds: ['garage_power_15kw'],
          gridItems: [
            {
              id: 'item_1',
              facilityId: 'garage',
              objectType: 'workbench_rack',
              gridX: 1,
              gridY: 1,
              width: 2,
              height: 1,
              rotation: 0,
              wallMounted: false,
              fixed: false,
              rackId: 'rack_1',
            },
            {
              id: 'item_2',
              facilityId: 'garage',
              objectType: 'founder_desk',
              gridX: 5,
              gridY: 1,
              width: 2,
              height: 1,
              rotation: 0,
              wallMounted: false,
              fixed: true,
            },
            {
              id: 'item_3',
              facilityId: 'garage',
              objectType: 'electrical_panel',
              gridX: 0,
              gridY: 3,
              width: 1,
              height: 1,
              rotation: 0,
              wallMounted: true,
              fixed: true,
            },
            {
              id: 'item_4',
              facilityId: 'garage',
              objectType: 'garage_door',
              gridX: 3,
              gridY: 7,
              width: 2,
              height: 1,
              rotation: 0,
              wallMounted: true,
              fixed: true,
            },
            // Player-placed cooling object using item_7 (must not collide with office-c!)
            {
              id: 'item_7',
              facilityId: 'garage',
              objectType: 'split_ac',
              gridX: 0,
              gridY: 1,
              width: 1,
              height: 1,
              rotation: 0,
              wallMounted: true,
              fixed: false,
            },
          ],
          telemetry: {
            itPowerKw: 0.72,
            hvacPowerKw: 0.35,
            overheadPowerKw: 0.4,
            totalPowerKw: 1.47,
            pue: 2.04,
            heatInputKw: 0.72,
            coolingCapacityKw: 10.5,
            hvacDutyCycle: 0.15,
            temperatureC: 22.4,
            targetTemperatureC: 22.1,
            throttleFactor: 1,
            powerCapFactor: 1,
            powerOverloaded: false,
            wearRatePerTick: 0.004,
          },
        },
        'nave-b1': {
          id: 'nave-b1',
          unlocked: false,
          purchasedAtDay: null,
          maxPowerKw: 60,
          appliedUpgradeIds: [],
          gridItems: [
            {
              id: 'item_5',
              facilityId: 'nave-b1',
              objectType: 'office_glass',
              gridX: 9,
              gridY: 0,
              width: 3,
              height: 2,
              rotation: 0,
              wallMounted: false,
              fixed: true,
            },
            {
              id: 'item_6',
              facilityId: 'nave-b1',
              objectType: 'electrical_panel',
              gridX: 0,
              gridY: 4,
              width: 1,
              height: 1,
              rotation: 0,
              wallMounted: true,
              fixed: true,
            },
          ],
          telemetry: {
            itPowerKw: 0,
            hvacPowerKw: 0,
            overheadPowerKw: 1.8,
            totalPowerKw: 1.8,
            pue: 1.28,
            heatInputKw: 0,
            coolingCapacityKw: 6,
            hvacDutyCycle: 0.15,
            temperatureC: 21,
            targetTemperatureC: 21,
            throttleFactor: 1,
            powerCapFactor: 1,
            powerOverloaded: false,
            wearRatePerTick: 0.004,
          },
        },
      },
      inventory: {
        ssd_flashvolt_2tb: 2,
      },
      templates: [
        {
          id: 'tpl_1',
          name: 'Dev Box v1',
          spec: {
            chassisId: 'chassis_tower_dev',
            motherboardId: 'mb_xserver_m100',
            cpuId: 'cpu_vertex_7600',
            cpuCount: 1,
            ramId: 'ram_hyperbit_64',
            ramCount: 2,
            gpuId: 'gpu_vorta_4080',
            gpuCount: 2,
            storageId: 'ssd_flashvolt_2tb',
            storageCount: 1,
            psuId: 'psu_voltcore_1600',
            psuCount: 1,
            coolingId: 'cool_cryoflow_high',
            networkId: null,
          },
          stats: {
            computeTflops: 166,
            vramGb: 32,
            ramGb: 128,
            storageTb: 2,
            storageReadGbps: 3.5,
            networkGbps: 1,
            idleWatts: 128,
            loadWatts: 859,
            estimatedLoadTempC: 61,
            coolingHeadroomWatts: 841,
            psuHeadroomRatio: 1.86,
            buildCostEur: 4720,
            rackUnits: 0,
          },
          createdAtDay: 1,
        },
      ],
      servers: [
        {
          id: 'srv_1',
          name: 'GARAGE-001',
          templateId: 'tpl_1',
          facilityId: 'garage',
          rackId: 'rack_1',
          spec: {
            chassisId: 'chassis_tower_dev',
            motherboardId: 'mb_xserver_m100',
            cpuId: 'cpu_vertex_7600',
            cpuCount: 1,
            ramId: 'ram_hyperbit_64',
            ramCount: 2,
            gpuId: 'gpu_vorta_4080',
            gpuCount: 2,
            storageId: 'ssd_flashvolt_2tb',
            storageCount: 1,
            psuId: 'psu_voltcore_1600',
            psuCount: 1,
            coolingId: 'cool_cryoflow_high',
            networkId: null,
          },
          stats: {
            computeTflops: 166,
            vramGb: 32,
            ramGb: 128,
            storageTb: 2,
            storageReadGbps: 3.5,
            networkGbps: 1,
            idleWatts: 128,
            loadWatts: 859,
            estimatedLoadTempC: 61,
            coolingHeadroomWatts: 841,
            psuHeadroomRatio: 1.86,
            buildCostEur: 4720,
            rackUnits: 0,
          },
          workload: 'inference',
          assignedProjectId: 'mdl_1',
          wear: 12.5,
          status: 'ok',
          createdAtDay: 1,
        },
      ],
      racks: [
        {
          id: 'rack_1',
          facilityId: 'garage',
          objectType: 'workbench_rack',
          label: 'Banco Dev 01',
          gridX: 1,
          gridY: 1,
          capacityU: 4,
          serverIds: ['srv_1'],
        },
      ],
      ownedDatasetIds: ['dataset_web_public', 'dataset_open_code'],
      models: [
        {
          id: 'mdl_1',
          name: 'IberiaMini-1B',
          size: '1B',
          specialty: 'conversational',
          datasetId: 'dataset_web_public',
          status: 'published',
          phase: 'publication',
          progressPct: 100,
          workCompletedTflopsH: 900,
          requiredWorkTflopsH: 900,
          lastLogProgressPct: 100,
          estimatedQuality: { overall: 54, reasoning: 52, coding: 50, knowledge: 53, efficiency: 61 },
          finalQuality: { overall: 54, reasoning: 52, coding: 50, knowledge: 53, efficiency: 61 },
          priceTier: 'standard',
          pricePerMillionTokensEur: 1.25,
          assignedTrainingServerIds: [],
          assignedInferenceServerIds: ['srv_1'],
          inferenceCapacityUnits: 210,
          inferenceDemandUnits: 120,
          inferenceUtilization: 0.57,
          slaRatio: 1,
          organicDailyRevenueEur: 624,
          logs: [
            {
              id: 'log_1',
              day: 1,
              tickInDay: 50,
              phase: 'pretraining',
              code: 'log.trainingStarted',
              params: { name: 'IberiaMini-1B', size: '1B', dataset: 'dataset_web_public' },
            },
          ],
          createdAtDay: 1,
          completedAtDay: 4,
          publishedAtDay: 4,
        },
      ],
      availableOffers: [
        {
          offerId: 'offer_2',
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
          maxStrikes: 3,
          expiresAtDay: 12,
        },
      ],
      activeContracts: [
        {
          id: 'ctr_1',
          templateId: 'contract_pyme_chat',
          clientName: 'Bazar Iberia S.L.',
          tier: 1,
          requiredSpecialty: 'conversational',
          minQuality: 35,
          assignedModelId: 'mdl_1',
          demandUnits: 70,
          dailyPayoutEur: 420,
          penaltyRate: 0.25,
          reputationReward: 3,
          startedAtDay: 5,
          endsAtDay: 15,
          daysRemaining: 6,
          strikes: 0,
          maxStrikes: 3,
          lastSlaRatio: 1,
          lastPaidEur: 420,
          totalEarnedEur: 1680,
        },
      ],
      economy: {
        balanceEur: 18450.5,
        electricityRateEurPerKwh: 0.18,
        maintenanceDailyRate: 0.0008,
        hardwareResaleFactor: 0.6,
        bankruptcyWarningThresholdEur: -5000,
        dayAccumulator: {
          apiRevenueEur: 312,
          contractsRevenueEur: 0,
          hardwareSalesEur: 0,
          electricityCostEur: 3.2,
          maintenanceCostEur: 0,
          rentCostEur: 0,
          capexEur: 0,
          kwhConsumed: 17.8,
          pueSum: 146.88,
          pueSamples: 72,
        },
        lastDaySummary: {
          day: 8,
          cashEndEur: 18138.5,
          apiRevenueEur: 624,
          contractsRevenueEur: 420,
          hardwareSalesEur: 0,
          electricityCostEur: 6.4,
          maintenanceCostEur: 3.78,
          rentCostEur: 0,
          capexEur: 0,
          netProfitEur: 1033.82,
          kwhConsumed: 35.5,
          avgPue: 2.04,
          playerMarketSharePct: 3.2,
        },
        financeHistory: [
          {
            day: 8,
            cashEndEur: 18138.5,
            apiRevenueEur: 624,
            contractsRevenueEur: 420,
            hardwareSalesEur: 0,
            electricityCostEur: 6.4,
            maintenanceCostEur: 3.78,
            rentCostEur: 0,
            capexEur: 0,
            netProfitEur: 1033.82,
            kwhConsumed: 35.5,
            avgPue: 2.04,
            playerMarketSharePct: 3.2,
          },
        ],
        lifetimeRevenueEur: 5200,
        lifetimeExpensesEur: 11749.5,
        daysSinceLastRent: 8,
      },
      // Old v1 rival colors (OpenAjo had #10B981 green collision!)
      rivals: [
        {
          id: 'openajo',
          name: 'OpenAjo',
          color: '#10B981',
          specialty: 'conversational',
          modelName: 'OA-4',
          releaseNumber: 1,
          quality: 84,
          priceIndex: 62,
          reputation: 88,
          marketSharePct: 29,
          previousMarketSharePct: 30,
          launchCountdownDays: 20,
          qualityCeiling: 97,
        },
        {
          id: 'claudia',
          name: 'ClaudIA',
          color: '#A855F7',
          specialty: 'coding',
          modelName: 'ClaudIA-3.5',
          releaseNumber: 1,
          quality: 82,
          priceIndex: 58,
          reputation: 82,
          marketSharePct: 19.4,
          previousMarketSharePct: 20,
          launchCountdownDays: 18,
          qualityCeiling: 96,
        },
        {
          id: 'geminito',
          name: 'Geminito',
          color: '#3B82F6',
          specialty: 'reasoning',
          modelName: 'Gemi-2',
          releaseNumber: 1,
          quality: 80,
          priceIndex: 50,
          reputation: 79,
          marketSharePct: 17.5,
          previousMarketSharePct: 18,
          launchCountdownDays: 21,
          qualityCeiling: 96,
        },
        {
          id: 'microsofa',
          name: 'MicroSofá',
          color: '#06B6D4',
          specialty: 'conversational',
          modelName: 'SofáAI',
          releaseNumber: 1,
          quality: 76,
          priceIndex: 54,
          reputation: 76,
          marketSharePct: 12.6,
          previousMarketSharePct: 13,
          launchCountdownDays: 25,
          qualityCeiling: 94,
        },
        {
          id: 'metamente',
          name: 'MetaMente',
          color: '#F59E0B',
          specialty: 'coding',
          modelName: 'MetaMente-L',
          releaseNumber: 1,
          quality: 74,
          priceIndex: 28,
          reputation: 70,
          marketSharePct: 9.7,
          previousMarketSharePct: 10,
          launchCountdownDays: 19,
          qualityCeiling: 93,
        },
        {
          id: 'antropicon',
          name: 'Antropicón',
          color: '#EF4444',
          specialty: 'reasoning',
          modelName: 'Antropicón-2',
          releaseNumber: 1,
          quality: 77,
          priceIndex: 60,
          reputation: 72,
          marketSharePct: 8.6,
          previousMarketSharePct: 9,
          launchCountdownDays: 24,
          qualityCeiling: 95,
        },
      ],
      playerMarketSharePct: 3.2,
      previousPlayerMarketSharePct: 2.9,
      marketHistory: [
        {
          day: 8,
          playerSharePct: 3.2,
          rivals: {
            openajo: 29,
            claudia: 19.4,
            geminito: 17.5,
            microsofa: 12.6,
            metamente: 9.7,
            antropicon: 8.6,
          },
        },
      ],
      notifications: [
        {
          id: 'notif_1',
          day: 1,
          tickInDay: 48,
          severity: 'info',
          type: 'system',
          code: 'notif.welcomeGarage',
          params: { cash: 25000 },
          read: true,
        },
      ],
      reputation: 31,
      nextIds: {
        server: 2,
        template: 2,
        rack: 2,
        gridItem: 8,
        model: 2,
        contract: 2,
        offer: 4,
        notification: 2,
        log: 2,
      },
      flags: {
        liquidityCrisisActive: false,
        firstServerBuilt: true,
        firstModelPublished: true,
        secondFacilityUnlocked: false,
      },
    },
  };
}

describe('save/migrations v1 -> v2 -> v3 -> v4', () => {
  it('migrates a realistic v1 MVP save to schemaVersion 4 cleanly without losing data', () => {
    expect(SCHEMA_VERSION).toBe(4);
    expect(APP_VERSION).toBe('0.4.0');

    const v1Payload = buildRealisticV1Save();
    const res = importSaveJson(JSON.stringify(v1Payload));
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    expect(res.value.schemaVersion).toBe(4);
    const s = res.value.state;
    expect(s.schemaVersion).toBe(4);

    // Core v1 data preserved
    expect(s.companyName).toBe('Iberia AI Garage');
    expect(s.clock.day).toBe(9);
    expect(s.economy.balanceEur).toBe(18450.5);
    expect(s.facilities.garage.maxPowerKw).toBe(15);
    expect(s.facilities['nave-b1'].unlocked).toBe(false);
    expect(s.servers).toHaveLength(1);
    expect(s.servers[0].id).toBe('srv_1');
    expect(s.servers[0].inferenceAssignments).toEqual([
      { modelId: 'mdl_1', vramGb: 4, weightPct: 100 },
    ]);
    expect(s.facilities['metro-dc'].unlocked).toBe(false);
    expect(s.facilities['campus-hq'].unlocked).toBe(false);
    expect(s.flags.metroDcUnlocked).toBe(false);
    expect(s.flags.campusHqUnlocked).toBe(false);
    expect(s.racks).toHaveLength(1);
    expect(s.templates).toHaveLength(1);
    expect(s.models).toHaveLength(1);
    expect(s.ownedDatasetIds).toEqual(['dataset_web_public', 'dataset_open_code']);
    expect(s.activeContracts).toHaveLength(1);
    expect(s.availableOffers).toHaveLength(1);
    expect(s.notifications).toHaveLength(1);
    expect(s.reputation).toBe(31);
    expect(s.flags.firstServerBuilt).toBe(true);
    expect(s.flags.firstModelPublished).toBe(true);
    expect(s.flags.thirdFacilityUnlocked).toBe(false);

    // Office C injected locked with non-colliding grid item IDs, plus movable v0.3 decor props
    expect(s.facilities['office-c'].unlocked).toBe(false);
    const allGridIds = [
      ...s.facilities.garage.gridItems,
      ...s.facilities['nave-b1'].gridItems,
      ...s.facilities['office-c'].gridItems,
      ...s.facilities['metro-dc'].gridItems,
      ...s.facilities['campus-hq'].gridItems,
    ].map((i) => i.id);
    expect(new Set(allGridIds).size).toBe(allGridIds.length);
    expect(s.nextIds.gridItem).toBe(12);

    // v0.3 decor unlocking and garage props
    const desk = s.facilities.garage.gridItems.find((i) => i.objectType === 'founder_desk');
    expect(desk?.fixed).toBe(false);
    const garageDoor = s.facilities.garage.gridItems.find((i) => i.objectType === 'garage_door');
    expect(garageDoor?.fixed).toBe(true);
    const panel = s.facilities.garage.gridItems.find((i) => i.objectType === 'electrical_panel');
    expect(panel?.fixed).toBe(true);
    expect(s.facilities.garage.gridItems.some((i) => i.objectType === 'sofa_rug')).toBe(true);
    expect(s.facilities.garage.gridItems.some((i) => i.objectType === 'cardboard_boxes')).toBe(true);
    expect(s.facilities['nave-b1'].gridItems.find((i) => i.objectType === 'office_glass')?.fixed).toBe(false);
    expect(s.facilities['office-c'].gridItems.find((i) => i.objectType === 'office_glass')?.fixed).toBe(false);

    // Telemetry UPS defaults added to all facilities
    for (const fac of Object.values(s.facilities)) {
      expect(fac.telemetry.upsBackupKw).toBe(0);
      expect(fac.telemetry.upsAutonomyHours).toBe(0);
      expect(fac.telemetry.powerOutageActive).toBe(false);
    }

    // Rival colors updated to distinct Etapa 2 palette (no green/green collision)
    const defMap = new Map(RIVAL_DEFINITIONS.map((r) => [r.id, r.color]));
    for (const rival of s.rivals) {
      expect(rival.color).toBe(defMap.get(rival.id));
    }
    const openAjo = s.rivals.find((r) => r.id === 'openajo');
    expect(openAjo?.color).toBe('#A855F7');

    // Finance fields backfilled (incl. v0.3 loanPaymentEur & activeLoans)
    expect(s.economy.activeLoans).toEqual([]);
    expect(s.economy.dayAccumulator.salaryCostEur).toBe(0);
    expect(s.economy.dayAccumulator.researchCostEur).toBe(0);
    expect(s.economy.dayAccumulator.loanPaymentEur).toBe(0);
    expect(s.economy.lastDaySummary?.salaryCostEur).toBe(0);
    expect(s.economy.lastDaySummary?.researchCostEur).toBe(0);
    expect(s.economy.lastDaySummary?.loanPaymentEur).toBe(0);
    expect(s.economy.financeHistory[0].salaryCostEur).toBe(0);
    expect(s.economy.financeHistory[0].researchCostEur).toBe(0);
    expect(s.economy.financeHistory[0].loanPaymentEur).toBe(0);

    // v0.3 contract and tutorial flag defaults
    expect(s.activeContracts[0].maxStrikes).toBe(5);
    expect(s.activeContracts[0].graceDaysRemaining).toBe(0);
    expect(s.flags.tutorialCompleted).toBe(true);

    // Etapa 2 subsystems initialized
    expect(s.employees).toEqual([]);
    expect(s.candidatePool.length).toBeGreaterThanOrEqual(6);
    expect(s.candidateRefreshDay).toBe(9 + 7);
    expect(s.research).toEqual({
      pointsRp: 0,
      dailyRpRate: 2,
      unlockedNodeIds: [],
      activeProjects: [],
    });
    expect(s.events.enabled).toBe(true);
    expect(s.events.activeEvents).toEqual([]);
    expect(s.events.pendingModalEventId).toBeNull();
    expect(s.events.nextCheckDay).toBe(12);
    expect(s.automation).toEqual({
      autoRepairEnabled: true,
      autoMaintainThreshold: 65,
      dailyAutoBudgetEur: 5000,
      buildQueue: [],
    });
    expect(s.nextIds.employee).toBe(1);
    expect(s.nextIds.candidate).toBe(s.candidatePool.length + 1);
    expect(s.nextIds.event).toBe(1);
    expect(s.nextIds.buildOrder).toBe(1);
    expect(s.nextIds.loan).toBe(1);
  });

  it('migrates a v2 save to v3 safely, preserving progressed tutorialCompleted=false only for fresh saves', () => {
    const first = migrateSaveEnvelope(buildRealisticV1Save());
    expect(first.ok).toBe(true);
    if (!first.ok) return;

    // Strip v3-only fields to simulate a realistic v2 live autosave
    const v2Raw = structuredClone(first.value) as unknown as Record<string, unknown>;
    v2Raw.schemaVersion = 2;
    v2Raw.appVersion = '0.2.0';
    const v2State = v2Raw.state as Record<string, unknown>;
    v2State.schemaVersion = 2;
    v2State.clock = { day: 1, tickInDay: 48, totalTicks: 0, minutesPerTick: 10 };
    delete (v2State.economy as Record<string, unknown>).activeLoans;
    delete ((v2State.economy as Record<string, unknown>).dayAccumulator as Record<string, unknown>).loanPaymentEur;
    delete (v2State.nextIds as Record<string, unknown>).loan;
    delete (v2State.flags as Record<string, unknown>).tutorialCompleted;
    const v2Garage = (v2State.facilities as Record<string, Record<string, unknown>>).garage;
    v2Garage.gridItems = (v2Garage.gridItems as Array<Record<string, unknown>>).filter(
      (i) => i.objectType !== 'sofa_rug' && i.objectType !== 'cardboard_boxes',
    );
    (v2State.activeContracts as Array<Record<string, unknown>>)[0].maxStrikes = 3;
    delete (v2State.activeContracts as Array<Record<string, unknown>>)[0].graceDaysRemaining;

    const migrated = migrateSaveEnvelope(v2Raw);
    expect(migrated.ok).toBe(true);
    if (!migrated.ok) return;

    const s = migrated.value.state;
    expect(s.schemaVersion).toBe(4);
    expect(s.economy.activeLoans).toEqual([]);
    expect(s.economy.dayAccumulator.loanPaymentEur).toBe(0);
    expect(s.nextIds.loan).toBe(1);
    expect(s.flags.tutorialCompleted).toBe(false);
    expect(s.activeContracts[0].maxStrikes).toBe(5);
    expect(s.activeContracts[0].graceDaysRemaining).toBe(0);
    expect(s.facilities.garage.gridItems.some((i) => i.objectType === 'sofa_rug')).toBe(true);
    expect(s.facilities.garage.gridItems.some((i) => i.objectType === 'cardboard_boxes')).toBe(true);
  });

  it('rejects a v3 save missing economy.activeLoans', () => {
    const first = migrateSaveEnvelope(buildRealisticV1Save());
    expect(first.ok).toBe(true);
    if (!first.ok) return;

    const broken = structuredClone(first.value) as unknown as Record<string, unknown>;
    delete ((broken.state as Record<string, unknown>).economy as Record<string, unknown>).activeLoans;
    const res = migrateSaveEnvelope(broken);
    expect(res.ok).toBe(false);
  });

  it('migrates a v3 save to v4, injecting metro-dc/campus-hq and inferenceAssignments', () => {
    const first = migrateSaveEnvelope(buildRealisticV1Save());
    expect(first.ok).toBe(true);
    if (!first.ok) return;

    const v3Raw = structuredClone(first.value) as unknown as Record<string, unknown>;
    v3Raw.schemaVersion = 3;
    v3Raw.appVersion = '0.3.0';
    const v3State = v3Raw.state as Record<string, unknown>;
    v3State.schemaVersion = 3;
    const facilities = v3State.facilities as Record<string, unknown>;
    delete facilities['metro-dc'];
    delete facilities['campus-hq'];
    const flags = v3State.flags as Record<string, unknown>;
    delete flags.metroDcUnlocked;
    delete flags.campusHqUnlocked;
    const servers = v3State.servers as Array<Record<string, unknown>>;
    delete servers[0].inferenceAssignments;
    servers[0].workload = 'inference';
    servers[0].assignedProjectId = 'mdl_1';

    const migrated = migrateSaveEnvelope(v3Raw);
    expect(migrated.ok).toBe(true);
    if (!migrated.ok) return;

    const s = migrated.value.state;
    expect(s.schemaVersion).toBe(4);
    expect(s.companyName).toBe('Iberia AI Garage');
    expect(s.economy.balanceEur).toBe(18450.5);
    expect(s.facilities['metro-dc']).toBeDefined();
    expect(s.facilities['campus-hq']).toBeDefined();
    expect(s.facilities['metro-dc'].unlocked).toBe(false);
    expect(s.facilities['campus-hq'].unlocked).toBe(false);
    expect(s.flags.metroDcUnlocked).toBe(false);
    expect(s.flags.campusHqUnlocked).toBe(false);
    expect(s.servers[0].assignedProjectId).toBe('mdl_1');
    expect(s.servers[0].inferenceAssignments).toEqual([
      { modelId: 'mdl_1', vramGb: 4, weightPct: 100 },
    ]);
    expect(s.facilities.garage.telemetry.fiberUtilizationPct).toBe(0);
    expect(s.facilities.garage.telemetry.fiberThrottled).toBe(false);
  });

  it('is idempotent when re-run on already-migrated v4 state', () => {
    const first = migrateSaveEnvelope(buildRealisticV1Save());
    expect(first.ok).toBe(true);
    if (!first.ok) return;

    const second = migrateSaveEnvelope(first.value);
    expect(second.ok).toBe(true);
    if (!second.ok) return;

    expect(second.value.state).toEqual(first.value.state);
  });

  it('simulates 10 days (1440 ticks) cleanly on migrated v1 state with zero NaNs', () => {
    const migrated = migrateSaveEnvelope(buildRealisticV1Save());
    expect(migrated.ok).toBe(true);
    if (!migrated.ok) return;

    const after10Days = stepTicks(migrated.value.state, 1440);
    expect(after10Days.clock.day).toBe(19);
    expect(Number.isFinite(after10Days.economy.balanceEur)).toBe(true);
    expect(Number.isFinite(after10Days.playerMarketSharePct)).toBe(true);

    const shareSum =
      after10Days.playerMarketSharePct +
      after10Days.rivals.reduce((sum, r) => sum + r.marketSharePct, 0);
    expect(Math.abs(shareSum - 100)).toBeLessThan(0.01);

    for (const fac of Object.values(after10Days.facilities)) {
      expect(Number.isFinite(fac.telemetry.totalPowerKw)).toBe(true);
      expect(Number.isFinite(fac.telemetry.temperatureC)).toBe(true);
      expect(Number.isFinite(fac.telemetry.pue)).toBe(true);
    }
  });
});
