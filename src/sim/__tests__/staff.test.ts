import { describe, expect, it } from 'vitest';
import { EMPLOYEE_ROLE_EFFECT_CAPS } from '@/data/staff';
import { getComponentById } from '@/data/components';
import { getEffectiveComponentPrice } from '../availability';
import { createServerTemplateRecord, getSpecPartList } from '../compatibility';
import { SIM_CONSTANTS } from '../contracts';
import { createInitialGameState } from '../initialState';
import { getMaintenanceCostEur, getRepairCostEur } from '../physics';
import {
  assignEmployeeFacility,
  assignEmployeeProject,
  cancelAutoBuild,
  computeDailyPayrollEur,
  computeMonthlyPayrollEur,
  enqueueAutoBuild,
  fireEmployee,
  generateCandidatePool,
  getAiInferenceEfficiencyBonus,
  getAiTrainingSpeedBonus,
  getDataScientistDatasetDiscount,
  getDataScientistQualityBonus,
  getEmployeeEffectiveOutput,
  getFacilityWearReduction,
  getHardwareBuildCapacityForFacility,
  getResearcherDailyRpRate,
  getResearcherQualityBonus,
  getSalesOfferPayoutBonus,
  getStaffRoleBonuses,
  giveEmployeeBonus,
  hireEmployee,
  raiseEmployeeSalary,
  refreshCandidates,
  setAutomationSettings,
  staffEngine,
  stepAutoBuildQueue,
  stepStaffAutomation,
  stepStaffDaily,
  trainEmployee,
} from '../staff';
import type {
  EmployeeInstance,
  EmployeeRole,
  EmployeeSeniority,
  FacilityId,
  GameState,
  ServerBuildSpec,
  ServerInstance,
} from '../types';

const STARTER_TOWER_SPEC: ServerBuildSpec = {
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
};

function makeEmployee(
  overrides: Partial<EmployeeInstance> & {
    id: string;
    role: EmployeeRole;
    seniority?: EmployeeSeniority;
  },
): EmployeeInstance {
  return {
    name: `Emp ${overrides.id}`,
    seniority: overrides.seniority ?? 'mid',
    stars: 3,
    experience: 40,
    productivity: 1.0,
    monthlySalaryEur: 4000,
    motivation: 100,
    loyalty: 75,
    assignedFacilityId: 'garage',
    assignedProjectId: null,
    trainingCourseDaysLeft: 0,
    resignationWarningDays: 0,
    avatarSeed: 123,
    hiredAtDay: 1,
    ...overrides,
  };
}

function makeServer(
  id: string,
  templateId: string | null,
  overrides: Partial<ServerInstance> = {},
): ServerInstance {
  const tpl = createServerTemplateRecord('tpl_tmp', 'T', STARTER_TOWER_SPEC, 1);
  return {
    id,
    name: `SRV-${id}`,
    templateId,
    facilityId: 'garage',
    rackId: 'rack_1',
    spec: tpl.spec,
    stats: tpl.stats,
    workload: 'idle',
    assignedProjectId: null,
    inferenceAssignments: [],
    wear: 0,
    status: 'ok',
    createdAtDay: 1,
    ...overrides,
  };
}

function withTemplate(state: GameState, id = 'tpl_1', name = 'DevNode'): GameState {
  const tpl = createServerTemplateRecord(id, name, STARTER_TOWER_SPEC, state.clock.day);
  return {
    ...state,
    templates: [...state.templates, tpl],
    nextIds: { ...state.nextIds, template: state.nextIds.template + 1 },
  };
}

describe('StaffEngine — candidate pool & refresh', () => {
  it('generates deterministic candidate pools within configured size range', () => {
    const baseA = createInitialGameState({ seed: 42 });
    const baseB = createInitialGameState({ seed: 42 });

    const nextA = staffEngine.generateCandidatePool(baseA);
    const nextB = staffEngine.generateCandidatePool(baseB);
    const customCount = generateCandidatePool(baseA, 3);

    expect(nextA.candidatePool.length).toBeGreaterThanOrEqual(SIM_CONSTANTS.CANDIDATE_POOL_MIN);
    expect(nextA.candidatePool.length).toBeLessThanOrEqual(SIM_CONSTANTS.CANDIDATE_POOL_MAX);
    expect(nextA.candidatePool).toEqual(nextB.candidatePool);
    expect(customCount.candidatePool).toHaveLength(3);
    expect(nextA.candidateRefreshDay).toBe(
      baseA.clock.day + SIM_CONSTANTS.CANDIDATE_REFRESH_DAYS,
    );
  });

  it('supports manual paid refresh and blocks when funds are insufficient', () => {
    const state = createInitialGameState({ seed: 99 });
    const startCash = state.economy.balanceEur;
    const oldPoolIds = state.candidatePool.map((c) => c.id);

    const refreshed = refreshCandidates(state);
    expect(refreshed.ok).toBe(true);
    expect(refreshed.state.economy.balanceEur).toBe(
      startCash - SIM_CONSTANTS.CANDIDATE_REFRESH_FEE_EUR,
    );
    expect(refreshed.state.economy.dayAccumulator.salaryCostEur).toBe(
      SIM_CONSTANTS.CANDIDATE_REFRESH_FEE_EUR,
    );
    expect(refreshed.state.candidatePool.map((c) => c.id)).not.toEqual(oldPoolIds);

    const broke: GameState = {
      ...state,
      economy: { ...state.economy, balanceEur: SIM_CONSTANTS.CANDIDATE_REFRESH_FEE_EUR - 1 },
    };
    const denied = refreshCandidates(broke);
    expect(denied.ok).toBe(false);
    expect(denied.errorCode).toBe('error.insufficientFunds');
  });

  it('auto-refreshes candidates on candidateRefreshDay during stepStaffDaily', () => {
    const state = createInitialGameState({ seed: 101 });
    const initialIds = state.candidatePool.map((c) => c.id);

    const dayBefore: GameState = {
      ...state,
      clock: { ...state.clock, day: state.candidateRefreshDay - 1 },
    };
    expect(stepStaffDaily(dayBefore).candidatePool.map((c) => c.id)).toEqual(initialIds);

    const refreshDay: GameState = {
      ...state,
      clock: { ...state.clock, day: state.candidateRefreshDay },
    };
    const updated = stepStaffDaily(refreshDay);
    expect(updated.candidatePool.map((c) => c.id)).not.toEqual(initialIds);
    expect(updated.candidateRefreshDay).toBe(
      refreshDay.clock.day + SIM_CONSTANTS.CANDIDATE_REFRESH_DAYS,
    );
  });
});

describe('StaffEngine — hiring, firing, severance & assignments', () => {
  it('hires a candidate, charges hiring fee, updates daily RP rate, and emits notification', () => {
    let state = createInitialGameState({ seed: 123 });
    const candidate = state.candidatePool.find((c) => c.role === 'researcher')!;
    const startCash = state.economy.balanceEur;

    const result = hireEmployee(state, candidate.id, 'garage');
    expect(result.ok).toBe(true);
    state = result.state;

    expect(state.employees).toHaveLength(1);
    expect(state.employees[0].name).toBe(candidate.name);
    expect(state.employees[0].assignedFacilityId).toBe('garage');
    expect(state.candidatePool.some((c) => c.id === candidate.id)).toBe(false);
    expect(state.economy.balanceEur).toBe(startCash - candidate.hiringFeeEur);
    expect(state.research.dailyRpRate).toBeGreaterThan(SIM_CONSTANTS.BASE_DAILY_RP_RATE);
    expect(state.notifications[0].code).toBe('notif.employeeHired');
  });

  it('rejects hiring with missing candidate, locked facility, or insufficient cash', () => {
    const state = createInitialGameState({ seed: 123 });
    const candidate = state.candidatePool[0];

    expect(hireEmployee(state, 'cand_missing').errorCode).toBe('error.candidateNotFound');
    expect(hireEmployee(state, candidate.id, 'nave-b1').errorCode).toBe('error.facilityLocked');

    const broke: GameState = {
      ...state,
      economy: { ...state.economy, balanceEur: candidate.hiringFeeEur - 1 },
    };
    expect(hireEmployee(broke, candidate.id).errorCode).toBe('error.insufficientFunds');
  });

  it('fires an employee with severance pay and removes them even when cash is tight', () => {
    const state = createInitialGameState({ seed: 55 });
    const candidate = state.candidatePool.find((c) => c.role === 'researcher')!;
    const hired = hireEmployee(state, candidate.id).state;
    const emp = hired.employees[0];
    const cashBefore = 100;
    const lowCashState: GameState = {
      ...hired,
      economy: { ...hired.economy, balanceEur: cashBefore },
    };

    const fired = fireEmployee(lowCashState, emp.id);
    expect(fired.ok).toBe(true);
    const expectedSeverance = Math.round(emp.monthlySalaryEur * SIM_CONSTANTS.SEVERANCE_PAY_RATIO * 100) / 100;
    expect(fired.state.employees).toHaveLength(0);
    expect(fired.state.economy.balanceEur).toBe(cashBefore - expectedSeverance);
    expect(fired.state.research.dailyRpRate).toBe(SIM_CONSTANTS.BASE_DAILY_RP_RATE);
    expect(fired.state.notifications[0].code).toBe('notif.employeeFired');
  });

  it('assigns employees to unlocked facilities and existing projects', () => {
    let state = createInitialGameState({ seed: 12 });
    const emp = makeEmployee({ id: 'emp_1', role: 'ai_eng' });
    state = {
      ...state,
      employees: [emp],
      facilities: {
        ...state.facilities,
        'nave-b1': { ...state.facilities['nave-b1'], unlocked: true },
      },
      models: [
        {
          id: 'model_1',
          name: 'NB-1',
          size: '1B',
          specialty: 'conversational',
          datasetId: 'dataset_web_public',
          status: 'training',
          phase: 'pretraining',
          progressPct: 10,
          workCompletedTflopsH: 10,
          requiredWorkTflopsH: 100,
          lastLogProgressPct: 0,
          estimatedQuality: { overall: 50, reasoning: 50, coding: 50, knowledge: 50, efficiency: 50 },
          finalQuality: null,
          priceTier: 'standard',
          pricePerMillionTokensEur: 2,
          assignedTrainingServerIds: [],
          assignedInferenceServerIds: [],
          inferenceCapacityUnits: 0,
          inferenceDemandUnits: 0,
          inferenceUtilization: 0,
          slaRatio: 1,
          organicDailyRevenueEur: 0,
          logs: [],
          createdAtDay: 1,
          completedAtDay: null,
          publishedAtDay: null,
        },
      ],
    };

    expect(assignEmployeeFacility(state, emp.id, 'office-c').errorCode).toBe(
      'error.facilityLocked',
    );
    const moved = assignEmployeeFacility(state, emp.id, 'nave-b1');
    expect(moved.ok).toBe(true);
    expect(moved.state.employees[0].assignedFacilityId).toBe('nave-b1');

    expect(assignEmployeeProject(moved.state, emp.id, 'missing_model').errorCode).toBe(
      'error.invalidProject',
    );
    const assigned = assignEmployeeProject(moved.state, emp.id, 'model_1');
    expect(assigned.ok).toBe(true);
    expect(assigned.state.employees[0].assignedProjectId).toBe('model_1');

    const cleared = assignEmployeeProject(assigned.state, emp.id, null);
    expect(cleared.ok).toBe(true);
    expect(cleared.state.employees[0].assignedProjectId).toBeNull();
  });
});

describe('StaffEngine — morale, bonus, raise, training, resignation & payroll', () => {
  it('computes monthly and daily payroll accurately', () => {
    const base = createInitialGameState({ seed: 1 });
    const state: GameState = {
      ...base,
      employees: [
        makeEmployee({ id: 'e1', role: 'ai_eng', monthlySalaryEur: 4500 }),
        makeEmployee({ id: 'e2', role: 'maintenance_tech', monthlySalaryEur: 3000 }),
      ],
    };

    expect(computeMonthlyPayrollEur(state)).toBe(7500);
    expect(computeDailyPayrollEur(state)).toBe(250);
  });

  it('applies bonus and salary raise boosts and clears resignation warnings', () => {
    const base = createInitialGameState({ seed: 2 });
    const emp = makeEmployee({
      id: 'e1',
      role: 'ai_eng',
      monthlySalaryEur: 4000,
      motivation: 20,
      loyalty: 15,
      resignationWarningDays: 2,
    });
    const state: GameState = { ...base, employees: [emp] };

    const bonused = giveEmployeeBonus(state, emp.id, 1000);
    expect(bonused.ok).toBe(true);
    expect(bonused.state.employees[0].motivation).toBe(38);
    expect(bonused.state.employees[0].loyalty).toBe(21);
    expect(bonused.state.employees[0].resignationWarningDays).toBe(0);
    expect(bonused.state.economy.balanceEur).toBe(base.economy.balanceEur - 1000);

    const raised = raiseEmployeeSalary(state, emp.id);
    expect(raised.ok).toBe(true);
    expect(raised.state.employees[0].monthlySalaryEur).toBe(4400);
    expect(raised.state.employees[0].motivation).toBe(32);
    expect(raised.state.employees[0].loyalty).toBe(35);
    expect(raised.state.employees[0].resignationWarningDays).toBe(0);
  });

  it('reduces output during training course and boosts skill on completion', () => {
    const base = createInitialGameState({ seed: 3 });
    const emp = makeEmployee({
      id: 'e1',
      role: 'researcher',
      experience: 30,
      productivity: 1.0,
      motivation: 80,
    });
    let state: GameState = { ...base, employees: [emp] };
    const normalOutput = getEmployeeEffectiveOutput(emp);

    const enrolled = trainEmployee(state, emp.id);
    expect(enrolled.ok).toBe(true);
    state = enrolled.state;
    expect(state.employees[0].trainingCourseDaysLeft).toBe(SIM_CONSTANTS.TRAINING_COURSE_DAYS);
    expect(getEmployeeEffectiveOutput(state.employees[0])).toBeCloseTo(normalOutput * 0.35, 3);
    expect(state.economy.balanceEur).toBe(
      base.economy.balanceEur - SIM_CONSTANTS.TRAINING_COURSE_COST_EUR,
    );
    expect(trainEmployee(state, emp.id).errorCode).toBe('error.employeeAlreadyTraining');

    for (let i = 0; i < SIM_CONSTANTS.TRAINING_COURSE_DAYS; i++) {
      state = stepStaffDaily(state);
    }

    const done = state.employees[0];
    expect(done.trainingCourseDaysLeft).toBe(0);
    expect(done.productivity).toBeCloseTo(1.12, 2);
    expect(done.experience).toBeGreaterThanOrEqual(42);
    expect(state.notifications.some((n) => n.code === 'notif.employeeTrainingDone')).toBe(true);
  });

  it('warns for 3 days and then resigns when motivation and loyalty remain critical', () => {
    const base = createInitialGameState({ seed: 4 });
    let state: GameState = {
      ...base,
      flags: { ...base.flags, liquidityCrisisActive: true },
      employees: [
        makeEmployee({
          id: 'e1',
          role: 'ai_eng',
          motivation: 20,
          loyalty: 15,
          resignationWarningDays: 0,
        }),
      ],
    };

    // Warning triggered (resignationWarningDays = 3)
    state = stepStaffDaily(state);
    expect(state.employees).toHaveLength(1);
    expect(state.employees[0].resignationWarningDays).toBe(3);
    expect(state.notifications[0].code).toBe('notif.employeeResignationRisk');

    // Countdown 3 -> 2 -> 1
    state = stepStaffDaily(state);
    expect(state.employees[0].resignationWarningDays).toBe(2);
    state = stepStaffDaily(state);
    expect(state.employees[0].resignationWarningDays).toBe(1);

    // Countdown 1 -> 0 -> resigned
    state = stepStaffDaily(state);
    expect(state.employees).toHaveLength(0);
    expect(state.notifications[0].code).toBe('notif.employeeResigned');
  });

  it('drifts morale up in comfortable room and regenerates reputation via sales', () => {
    const base = createInitialGameState({ seed: 5 });
    const startRep = base.reputation;
    let state: GameState = {
      ...base,
      employees: [
        makeEmployee({ id: 's1', role: 'sales', motivation: 45, loyalty: 60 }),
      ],
    };

    for (let i = 0; i < 7; i++) {
      state = stepStaffDaily(state);
    }

    expect(state.employees[0].motivation).toBeGreaterThan(45);
    expect(state.employees[0].experience).toBeCloseTo(42.8, 1);
    expect(state.reputation).toBeCloseTo(
      startRep + EMPLOYEE_ROLE_EFFECT_CAPS.salesWeeklyReputationPerActive,
      2,
    );
  });

  it('drops morale and loyalty under overheating conditions', () => {
    const base = createInitialGameState({ seed: 6 });
    const state: GameState = {
      ...base,
      facilities: {
        ...base.facilities,
        garage: {
          ...base.facilities.garage,
          telemetry: { ...base.facilities.garage.telemetry, temperatureC: 37 },
        },
      },
      employees: [makeEmployee({ id: 'e1', role: 'ai_eng', motivation: 60, loyalty: 60 })],
    };

    const next = stepStaffDaily(state);
    expect(next.employees[0].motivation).toBe(57);
    expect(next.employees[0].loyalty).toBe(58.5);
  });
});

describe('StaffEngine — capped role bonuses', () => {
  it('strictly caps every role bonus according to EMPLOYEE_ROLE_EFFECT_CAPS', () => {
    const base = createInitialGameState({ seed: 7 });
    const leads = (role: EmployeeRole, count: number): EmployeeInstance[] =>
      Array.from({ length: count }, (_, i) =>
        makeEmployee({
          id: `${role}_${i}`,
          role,
          seniority: 'lead',
          productivity: 1.6,
          motivation: 100,
        }),
      );

    const state: GameState = {
      ...base,
      employees: [
        ...leads('ai_eng', 5),
        ...leads('researcher', 5),
        ...leads('data_scientist', 5),
        ...leads('sales', 5),
        ...leads('hardware_eng', 4),
        ...leads('maintenance_tech', 2),
      ],
    };

    expect(getAiTrainingSpeedBonus(state)).toBe(EMPLOYEE_ROLE_EFFECT_CAPS.aiEngSpeedBonusCap);
    expect(getAiInferenceEfficiencyBonus(state)).toBeLessThanOrEqual(0.4);
    expect(getResearcherQualityBonus(state)).toBe(
      EMPLOYEE_ROLE_EFFECT_CAPS.researcherQualityBonusCap,
    );
    expect(getDataScientistQualityBonus(state)).toBe(
      EMPLOYEE_ROLE_EFFECT_CAPS.dataScientistDatasetQualityCap,
    );
    expect(getDataScientistDatasetDiscount(state)).toBe(
      EMPLOYEE_ROLE_EFFECT_CAPS.dataScientistDatasetDiscountCap,
    );
    expect(getSalesOfferPayoutBonus(state)).toBe(EMPLOYEE_ROLE_EFFECT_CAPS.salesOfferPayoutCap);
    expect(getResearcherDailyRpRate(state)).toBeGreaterThan(SIM_CONSTANTS.BASE_DAILY_RP_RATE);
    expect(getFacilityWearReduction(state, 'garage')).toBeLessThanOrEqual(0.5);
    expect(getHardwareBuildCapacityForFacility(state, 'garage')).toBe(12);

    const summary = getStaffRoleBonuses(state, { facilityId: 'garage' });
    expect(summary.maintenanceTechCount).toBe(2);
    expect(summary.aiTrainingSpeedBonus).toBe(EMPLOYEE_ROLE_EFFECT_CAPS.aiEngSpeedBonusCap);
  });

  it('scopes ai_eng bonuses by assignedProjectId when a projectId is supplied', () => {
    const base = createInitialGameState({ seed: 8 });
    const state: GameState = {
      ...base,
      employees: [
        makeEmployee({ id: 'a1', role: 'ai_eng', seniority: 'senior', assignedProjectId: 'm1' }),
        makeEmployee({ id: 'a2', role: 'ai_eng', seniority: 'senior', assignedProjectId: 'm2' }),
        makeEmployee({ id: 'a3', role: 'ai_eng', seniority: 'junior', assignedProjectId: null }),
      ],
    };

    const m1Bonus = getAiTrainingSpeedBonus(state, 'm1');
    const allBonus = getAiTrainingSpeedBonus(state);
    expect(m1Bonus).toBeGreaterThan(0);
    expect(m1Bonus).toBeLessThan(allBonus);
  });
});

describe('StaffEngine — maintenance tech auto-repair & predictive maintenance', () => {
  it('auto-repairs faulted servers with discount only in staffed facilities and within daily budget', () => {
    const base = createInitialGameState({ seed: 10 });
    const srv1 = makeServer('1', null, { status: 'faulted', wear: 100 });
    const srv2 = makeServer('2', null, { status: 'faulted', wear: 100 });
    const srvOtherFac = makeServer('3', null, {
      status: 'faulted',
      wear: 100,
      facilityId: 'nave-b1' as FacilityId,
    });

    const discountedCost = Math.round(
      getRepairCostEur(srv1.stats.buildCostEur) *
        (1 - SIM_CONSTANTS.TECH_AUTO_REPAIR_DISCOUNT) *
        100,
    ) / 100;

    // Budget allows exactly 1 repair
    const state: GameState = {
      ...base,
      servers: [srv1, srv2, srvOtherFac],
      employees: [makeEmployee({ id: 't1', role: 'maintenance_tech', assignedFacilityId: 'garage' })],
      automation: {
        ...base.automation,
        autoRepairEnabled: true,
        dailyAutoBudgetEur: discountedCost + 1,
      },
    };

    const after = stepStaffAutomation(state);
    const repairedCount = after.servers.filter((s) => s.status === 'ok').length;
    expect(repairedCount).toBe(1);
    expect(after.servers.find((s) => s.id === '1')?.status).toBe('ok');
    expect(after.servers.find((s) => s.id === '1')?.wear).toBe(0);
    expect(after.servers.find((s) => s.id === '2')?.status).toBe('faulted');
    expect(after.servers.find((s) => s.id === '3')?.status).toBe('faulted');
    expect(after.economy.dayAccumulator.maintenanceCostEur).toBeCloseTo(discountedCost, 2);
    expect(after.notifications[0].code).toBe('notif.autoRepairDone');

    // Calling again on the same day must still respect dailyAutoBudgetEur
    const afterAgain = stepStaffAutomation(after);
    expect(afterAgain.servers.find((s) => s.id === '2')?.status).toBe('faulted');
  });

  it('respects autoMaintainThreshold and applies discount + critical guard with auto_predictive_maint', () => {
    const base = createInitialGameState({ seed: 11 });
    const srv = makeServer('1', null, { status: 'ok', wear: 70 });
    const normalMaintCost = getMaintenanceCostEur(srv.stats.buildCostEur);
    const discountedMaintCost =
      Math.round(normalMaintCost * (1 - SIM_CONSTANTS.TECH_AUTO_REPAIR_DISCOUNT) * 100) / 100;

    const withoutResearch: GameState = {
      ...base,
      servers: [srv],
      employees: [makeEmployee({ id: 't1', role: 'maintenance_tech' })],
      automation: {
        ...base.automation,
        autoMaintainThreshold: 65,
        dailyAutoBudgetEur: 5000,
      },
    };

    const afterNormal = stepStaffAutomation(withoutResearch);
    expect(afterNormal.servers[0].wear).toBe(10);
    expect(afterNormal.economy.dayAccumulator.maintenanceCostEur).toBeCloseTo(normalMaintCost, 2);

    const withResearch: GameState = {
      ...withoutResearch,
      research: {
        ...withoutResearch.research,
        unlockedNodeIds: ['auto_predictive_maint'],
      },
    };
    const afterPredictive = stepStaffAutomation(withResearch);
    expect(afterPredictive.servers[0].wear).toBe(10);
    expect(afterPredictive.economy.dayAccumulator.maintenanceCostEur).toBeCloseTo(
      discountedMaintCost,
      2,
    );

    // Even if autoMaintainThreshold is 0, predictive R&D guards servers >= 85 wear
    const criticalSrv = makeServer('2', null, { status: 'ok', wear: 90 });
    const guardState: GameState = {
      ...withResearch,
      servers: [criticalSrv],
      automation: { ...withResearch.automation, autoMaintainThreshold: 0 },
    };
    const afterGuard = stepStaffAutomation(guardState);
    expect(afterGuard.servers[0].wear).toBe(30);
  });
});

describe('StaffEngine — template auto-build queue', () => {
  it('gates enqueueAutoBuild behind hardware_eng or auto_batch_assembly and supports cancel', () => {
    const state = withTemplate(createInitialGameState({ seed: 20 }));

    const locked = enqueueAutoBuild(state, {
      templateId: 'tpl_1',
      facilityId: 'garage',
      targetRackId: 'rack_1',
      quantity: 2,
      buyMissingParts: true,
    });
    expect(locked.ok).toBe(false);
    expect(locked.errorCode).toBe('error.autoBuildLocked');

    const withEng: GameState = {
      ...state,
      employees: [makeEmployee({ id: 'h1', role: 'hardware_eng', seniority: 'junior' })],
    };
    const queued = enqueueAutoBuild(withEng, {
      templateId: 'tpl_1',
      facilityId: 'garage',
      targetRackId: 'rack_1',
      quantity: 2,
      buyMissingParts: true,
    });
    expect(queued.ok).toBe(true);
    expect(queued.state.automation.buildQueue).toHaveLength(1);

    const orderId = queued.state.automation.buildQueue[0].id;
    const cancelled = cancelAutoBuild(queued.state, orderId);
    expect(cancelled.ok).toBe(true);
    expect(cancelled.state.automation.buildQueue).toHaveLength(0);
    expect(cancelAutoBuild(cancelled.state, orderId).errorCode).toBe('error.orderNotFound');
  });

  it('builds queued servers within hardware_eng daily capacity, rack space, and budget with bulk discount', () => {
    const base = withTemplate(createInitialGameState({ seed: 21 }));
    const discountedCost = getSpecPartList(STARTER_TOWER_SPEC).reduce((sum, part) => {
      const comp = getComponentById(part.componentId)!;
      return sum + Math.round(comp.priceEur * 0.92 * 100) / 100 * part.quantity;
    }, 0);

    // Lead hardware_eng can build 3/day, but rack_1 (4U) only fits 2x 2U towers
    let state: GameState = {
      ...base,
      economy: { ...base.economy, balanceEur: 50000 },
      employees: [makeEmployee({ id: 'h1', role: 'hardware_eng', seniority: 'lead' })],
      research: { ...base.research, unlockedNodeIds: ['auto_batch_assembly'] },
      automation: {
        ...base.automation,
        dailyAutoBudgetEur: discountedCost * 2 + 10,
      },
    };

    state = enqueueAutoBuild(state, {
      templateId: 'tpl_1',
      facilityId: 'garage',
      targetRackId: 'rack_1',
      quantity: 3,
      buyMissingParts: true,
    }).state;

    const after = stepAutoBuildQueue(state);
    expect(after.servers).toHaveLength(2);
    expect(after.racks[0].serverIds).toHaveLength(2);
    expect(after.automation.buildQueue).toHaveLength(1);
    expect(after.automation.buildQueue[0].remainingCount).toBe(1);
    expect(after.economy.balanceEur).toBeCloseTo(50000 - discountedCost * 2, 2);
    expect(after.flags.firstServerBuilt).toBe(true);

    // Budget guard: setting budget below 1 server cost leaves queue untouched
    const lowBudgetState: GameState = {
      ...state,
      automation: { ...state.automation, dailyAutoBudgetEur: 100 },
    };
    const blocked = stepAutoBuildQueue(lowBudgetState);
    expect(blocked.servers).toHaveLength(0);
    expect(blocked.automation.buildQueue[0].remainingCount).toBe(3);
  });

  it('drops queued orders when target template is deleted and updates settings safely', () => {
    const base = withTemplate(createInitialGameState({ seed: 22 }));
    const withSettings = setAutomationSettings(base, {
      autoRepairEnabled: false,
      autoMaintainThreshold: 120,
      dailyAutoBudgetEur: -50,
    });
    expect(withSettings.ok).toBe(true);
    expect(withSettings.state.automation.autoRepairEnabled).toBe(false);
    expect(withSettings.state.automation.autoMaintainThreshold).toBe(99);
    expect(withSettings.state.automation.dailyAutoBudgetEur).toBe(0);

    let state: GameState = {
      ...base,
      employees: [makeEmployee({ id: 'h1', role: 'hardware_eng' })],
    };
    state = enqueueAutoBuild(state, {
      templateId: 'tpl_1',
      facilityId: 'garage',
      targetRackId: 'rack_1',
      quantity: 1,
    }).state;

    state = { ...state, templates: [] };
    const cleaned = stepAutoBuildQueue(state);
    expect(cleaned.automation.buildQueue).toHaveLength(0);
  });

  it('prices auto-build missing parts with GPU shortage multipliers and pauses research-locked templates', () => {
    const base = withTemplate(createInitialGameState({ seed: 23 }));
    let shortageState: GameState = {
      ...base,
      economy: { ...base.economy, balanceEur: 80000 },
      employees: [makeEmployee({ id: 'h1', role: 'hardware_eng', seniority: 'lead' })],
      events: {
        ...base.events,
        componentPriceMultipliers: { gpu: 1.35 },
        activeEvents: [
          {
            id: 'evt_gpu',
            kind: 'gpu_shortage',
            severity: 'warning',
            titleKey: 'event.gpu_shortage.title',
            descriptionKey: 'event.gpu_shortage.desc',
            startedAtDay: 1,
            remainingTicks: 20,
            resolved: false,
            chosenOptionId: null,
            choices: [],
          },
        ],
      },
      automation: { ...base.automation, dailyAutoBudgetEur: 50000 },
    };
    shortageState = enqueueAutoBuild(shortageState, {
      templateId: 'tpl_1',
      facilityId: 'garage',
      targetRackId: 'rack_1',
      quantity: 1,
      buyMissingParts: true,
    }).state;

    const expectedShortageCost = getSpecPartList(STARTER_TOWER_SPEC).reduce((sum, part) => {
      const comp = getComponentById(part.componentId)!;
      return sum + getEffectiveComponentPrice(shortageState, comp) * part.quantity;
    }, 0);
    const afterShortage = stepAutoBuildQueue(shortageState);
    expect(afterShortage.servers).toHaveLength(1);
    expect(afterShortage.economy.balanceEur).toBeCloseTo(80000 - expectedShortageCost, 2);
    expect(expectedShortageCost).toBeGreaterThan(base.templates[0].stats.buildCostEur);

    const lockedSpec: ServerBuildSpec = {
      chassisId: 'chassis_rack_4u',
      motherboardId: 'mb_xserver_pro_4u',
      cpuId: 'cpu_xeonix_9480',
      cpuCount: 2,
      ramId: 'ram_hyperbit_256_ecc',
      ramCount: 4,
      gpuId: 'gpu_compucore_a700',
      gpuCount: 4,
      storageId: 'ssd_flashvolt_8tb_pro',
      storageCount: 2,
      psuId: 'psu_voltcore_2000_red',
      psuCount: 2,
      coolingId: 'cool_cryoflow_liquid',
      networkId: 'nic_netpulse_100g',
    };
    const lockedTpl = createServerTemplateRecord('tpl_locked', 'Locked4U', lockedSpec, 1);
    let lockedState: GameState = {
      ...base,
      templates: [lockedTpl],
      economy: { ...base.economy, balanceEur: 200000 },
      employees: [
        makeEmployee({
          id: 'h1',
          role: 'hardware_eng',
          seniority: 'lead',
          assignedFacilityId: 'nave-b1',
        }),
      ],
      automation: { ...base.automation, dailyAutoBudgetEur: 200000 },
      facilities: {
        ...base.facilities,
        'nave-b1': { ...base.facilities['nave-b1'], unlocked: true },
      },
    };
    const placed = {
      ...lockedState,
      racks: [
        ...lockedState.racks,
        {
          id: 'rack_nave',
          facilityId: 'nave-b1' as const,
          objectType: 'rack_24u' as const,
          label: 'Rack 24U #9',
          gridX: 1,
          gridY: 1,
          capacityU: 24,
          serverIds: [],
        },
      ],
    };
    lockedState = enqueueAutoBuild(placed, {
      templateId: 'tpl_locked',
      facilityId: 'nave-b1',
      targetRackId: 'rack_nave',
      quantity: 1,
      buyMissingParts: true,
    }).state;

    const paused = stepAutoBuildQueue(lockedState);
    expect(paused.servers).toHaveLength(0);
    expect(paused.automation.buildQueue).toHaveLength(1);
    expect(paused.automation.buildQueue[0].remainingCount).toBe(1);

    const unlocked = stepAutoBuildQueue({
      ...paused,
      research: { ...paused.research, unlockedNodeIds: ['hw_rack_architecture'] },
    });
    expect(unlocked.servers).toHaveLength(1);
    expect(unlocked.automation.buildQueue).toHaveLength(0);
  });
});
