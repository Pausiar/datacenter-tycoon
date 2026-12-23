import { getComponentById } from '@/data/components';
import { EMPLOYEE_ROLE_EFFECT_CAPS } from '@/data/staff';
import { getEffectiveComponentPrice } from './availability';
import { getRackUsedUnits, getServerRackUnits } from './cluster';
import {
  calculateMissingParts,
  createServerInstanceRecord,
  evaluateServerBuild,
  getSpecPartList,
} from './compatibility';
import { SIM_CONSTANTS } from './contracts';
import type { StaffEngine } from './contracts';
import { generateDeterministicCandidates } from './initialState';
import { clamp, pushNotification, roundTo } from './notifications';
import { getMaintenanceCostEur, getRepairCostEur } from './physics';
import { hasResearch, isComponentUnlockedByResearch } from './research';
import { randomInt } from './rng';
import type {
  ActionResult,
  AutoBuildOrder,
  AutomationSettings,
  EmployeeInstance,
  EmployeeSeniority,
  FacilityId,
  GameState,
} from './types';
import { EMPLOYEE_SENIORITIES } from './types';

const TRAINING_OUTPUT_MULTIPLIER = 0.35;
const HARDWARE_WEAR_REDUCTION_CAP = 0.5;
const AI_INFERENCE_EFFICIENCY_CAP = 0.4;
const PREDICTIVE_CRITICAL_WEAR_THRESHOLD = 85;
const RESIGNATION_WARNING_DAYS = 3;
const COMFORTABLE_MOTIVATION_TARGET = 75;
const PREVENTIVE_MAINTENANCE_WEAR_DROP = 60;

export interface StaffRoleBonuses {
  aiTrainingSpeedBonus: number;
  aiInferenceEfficiencyBonus: number;
  researcherDailyRp: number;
  researcherQualityBonus: number;
  dataScientistQualityBonus: number;
  dataScientistDatasetDiscount: number;
  salesOfferPayoutBonus: number;
  salesWeeklyReputationGain: number;
  hardwareWearReduction: number;
  hardwareDailyBuildCapacity: number;
  maintenanceTechCount: number;
}

export function getSeniorityIndex(seniority: EmployeeSeniority): number {
  const idx = EMPLOYEE_SENIORITIES.indexOf(seniority);
  return idx >= 0 ? idx : 0;
}

export function getEmployeeEffectiveOutput(employee: EmployeeInstance): number {
  const motivationFactor = 0.55 + 0.45 * (clamp(employee.motivation, 0, 100) / 100);
  const trainingFactor = employee.trainingCourseDaysLeft > 0 ? TRAINING_OUTPUT_MULTIPLIER : 1;
  return roundTo(employee.productivity * motivationFactor * trainingFactor, 4);
}

function isEmployeeAssignedToProject(
  employee: EmployeeInstance,
  projectId?: string | null,
): boolean {
  if (!projectId) return true;
  return employee.assignedProjectId === null || employee.assignedProjectId === projectId;
}

export function hasMaintenanceTechInFacility(
  state: GameState,
  facilityId: FacilityId,
): boolean {
  return state.employees.some(
    (emp) =>
      emp.role === 'maintenance_tech' &&
      emp.assignedFacilityId === facilityId &&
      emp.trainingCourseDaysLeft === 0,
  );
}

export function getHardwareBuildCapacityForFacility(
  state: GameState,
  facilityId: FacilityId,
): number {
  let capacity = 0;
  for (const emp of state.employees) {
    if (emp.role !== 'hardware_eng' || emp.assignedFacilityId !== facilityId) continue;
    const baseBuilds = EMPLOYEE_ROLE_EFFECT_CAPS.hardwareEngDailyBuilds[getSeniorityIndex(emp.seniority)];
    capacity +=
      emp.trainingCourseDaysLeft > 0
        ? Math.floor(baseBuilds * TRAINING_OUTPUT_MULTIPLIER)
        : baseBuilds;
  }
  return capacity;
}

export function getFacilityWearReduction(state: GameState, facilityId: FacilityId): number {
  let total = 0;
  for (const emp of state.employees) {
    if (emp.role !== 'hardware_eng' || emp.assignedFacilityId !== facilityId) continue;
    const base = EMPLOYEE_ROLE_EFFECT_CAPS.hardwareEngWearReduction[getSeniorityIndex(emp.seniority)];
    const motivationFactor = 0.55 + 0.45 * (clamp(emp.motivation, 0, 100) / 100);
    const trainingFactor = emp.trainingCourseDaysLeft > 0 ? TRAINING_OUTPUT_MULTIPLIER : 1;
    total += base * motivationFactor * trainingFactor;
  }
  return roundTo(Math.min(HARDWARE_WEAR_REDUCTION_CAP, total), 4);
}

export function getAiTrainingSpeedBonus(
  state: GameState,
  projectId?: string | null,
): number {
  let total = 0;
  for (const emp of state.employees) {
    if (emp.role !== 'ai_eng' || !isEmployeeAssignedToProject(emp, projectId)) continue;
    const base = EMPLOYEE_ROLE_EFFECT_CAPS.aiEngSpeedBonusPerEmployee[getSeniorityIndex(emp.seniority)];
    total += base * getEmployeeEffectiveOutput(emp);
  }
  return roundTo(Math.min(EMPLOYEE_ROLE_EFFECT_CAPS.aiEngSpeedBonusCap, total), 4);
}

export function getAiInferenceEfficiencyBonus(
  state: GameState,
  projectId?: string | null,
): number {
  let total = 0;
  for (const emp of state.employees) {
    if (emp.role !== 'ai_eng' || !isEmployeeAssignedToProject(emp, projectId)) continue;
    const level = getSeniorityIndex(emp.seniority) + 1;
    const motivationFactor = 0.55 + 0.45 * (clamp(emp.motivation, 0, 100) / 100);
    const trainingFactor = emp.trainingCourseDaysLeft > 0 ? TRAINING_OUTPUT_MULTIPLIER : 1;
    total += EMPLOYEE_ROLE_EFFECT_CAPS.aiEngInferenceEfficiencyPerLevel * level * motivationFactor * trainingFactor;
  }
  return roundTo(Math.min(AI_INFERENCE_EFFICIENCY_CAP, total), 4);
}

export function getResearcherDailyRpRate(state: GameState): number {
  let total = SIM_CONSTANTS.BASE_DAILY_RP_RATE;
  for (const emp of state.employees) {
    if (emp.role !== 'researcher') continue;
    const baseRp = EMPLOYEE_ROLE_EFFECT_CAPS.researcherDailyRp[getSeniorityIndex(emp.seniority)];
    total += baseRp * getEmployeeEffectiveOutput(emp);
  }
  return roundTo(total, 2);
}

export function getResearcherQualityBonus(
  state: GameState,
  projectId?: string | null,
): number {
  let total = 0;
  for (const emp of state.employees) {
    if (emp.role !== 'researcher' || !isEmployeeAssignedToProject(emp, projectId)) continue;
    const base = EMPLOYEE_ROLE_EFFECT_CAPS.researcherQualityBonusPerActive[getSeniorityIndex(emp.seniority)];
    total += base * getEmployeeEffectiveOutput(emp);
  }
  return roundTo(Math.min(EMPLOYEE_ROLE_EFFECT_CAPS.researcherQualityBonusCap, total), 3);
}

export function getDataScientistQualityBonus(
  state: GameState,
  projectId?: string | null,
): number {
  let total = 0;
  for (const emp of state.employees) {
    if (emp.role !== 'data_scientist' || !isEmployeeAssignedToProject(emp, projectId)) continue;
    const base = EMPLOYEE_ROLE_EFFECT_CAPS.dataScientistDatasetQualityBonus[getSeniorityIndex(emp.seniority)];
    total += base * getEmployeeEffectiveOutput(emp);
  }
  return roundTo(Math.min(EMPLOYEE_ROLE_EFFECT_CAPS.dataScientistDatasetQualityCap, total), 4);
}

export function getDataScientistDatasetDiscount(state: GameState): number {
  const activeCount = state.employees.filter(
    (emp) => emp.role === 'data_scientist' && emp.trainingCourseDaysLeft === 0,
  ).length;
  return roundTo(
    Math.min(
      EMPLOYEE_ROLE_EFFECT_CAPS.dataScientistDatasetDiscountCap,
      activeCount * EMPLOYEE_ROLE_EFFECT_CAPS.dataScientistDatasetDiscount,
    ),
    4,
  );
}

export function getSalesOfferPayoutBonus(state: GameState): number {
  let total = 0;
  for (const emp of state.employees) {
    if (emp.role !== 'sales') continue;
    const base = EMPLOYEE_ROLE_EFFECT_CAPS.salesOfferPayoutBonus[getSeniorityIndex(emp.seniority)];
    total += base * getEmployeeEffectiveOutput(emp);
  }
  return roundTo(Math.min(EMPLOYEE_ROLE_EFFECT_CAPS.salesOfferPayoutCap, total), 4);
}

export function getSalesWeeklyReputationGain(state: GameState): number {
  let total = 0;
  for (const emp of state.employees) {
    if (emp.role !== 'sales') continue;
    const factor = emp.trainingCourseDaysLeft > 0 ? TRAINING_OUTPUT_MULTIPLIER : 1;
    total += EMPLOYEE_ROLE_EFFECT_CAPS.salesWeeklyReputationPerActive * factor;
  }
  return roundTo(total, 4);
}

export function getStaffRoleBonuses(
  state: GameState,
  options?: { facilityId?: FacilityId; projectId?: string | null },
): StaffRoleBonuses {
  const facId = options?.facilityId;
  const projectId = options?.projectId;

  const hardwareDailyBuildCapacity = facId
    ? getHardwareBuildCapacityForFacility(state, facId)
    : (Object.keys(state.facilities) as FacilityId[]).reduce(
        (sum, id) => sum + getHardwareBuildCapacityForFacility(state, id),
        0,
      );

  const maintenanceTechCount = state.employees.filter(
    (emp) =>
      emp.role === 'maintenance_tech' &&
      emp.trainingCourseDaysLeft === 0 &&
      (facId ? emp.assignedFacilityId === facId : true),
  ).length;

  return {
    aiTrainingSpeedBonus: getAiTrainingSpeedBonus(state, projectId),
    aiInferenceEfficiencyBonus: getAiInferenceEfficiencyBonus(state, projectId),
    researcherDailyRp: getResearcherDailyRpRate(state),
    researcherQualityBonus: getResearcherQualityBonus(state, projectId),
    dataScientistQualityBonus: getDataScientistQualityBonus(state, projectId),
    dataScientistDatasetDiscount: getDataScientistDatasetDiscount(state),
    salesOfferPayoutBonus: getSalesOfferPayoutBonus(state),
    salesWeeklyReputationGain: getSalesWeeklyReputationGain(state),
    hardwareWearReduction: facId ? getFacilityWearReduction(state, facId) : 0,
    hardwareDailyBuildCapacity,
    maintenanceTechCount,
  };
}

export function computeMonthlyPayrollEur(state: GameState): number {
  const total = state.employees.reduce((sum, emp) => sum + emp.monthlySalaryEur, 0);
  return roundTo(total, 2);
}

export function computeDailyPayrollEur(state: GameState): number {
  return roundTo(computeMonthlyPayrollEur(state) / SIM_CONSTANTS.DAYS_PER_MONTH, 2);
}

function recordSalaryExpense(state: GameState, amountEur: number): GameState {
  const cost = roundTo(amountEur, 2);
  return {
    ...state,
    economy: {
      ...state.economy,
      balanceEur: roundTo(state.economy.balanceEur - cost, 2),
      dayAccumulator: {
        ...state.economy.dayAccumulator,
        salaryCostEur: roundTo(state.economy.dayAccumulator.salaryCostEur + cost, 2),
      },
      lifetimeExpensesEur: roundTo(state.economy.lifetimeExpensesEur + cost, 2),
    },
  };
}

function recordMaintenanceExpense(state: GameState, amountEur: number): GameState {
  const cost = roundTo(amountEur, 2);
  return {
    ...state,
    economy: {
      ...state.economy,
      balanceEur: roundTo(state.economy.balanceEur - cost, 2),
      dayAccumulator: {
        ...state.economy.dayAccumulator,
        maintenanceCostEur: roundTo(state.economy.dayAccumulator.maintenanceCostEur + cost, 2),
      },
      lifetimeExpensesEur: roundTo(state.economy.lifetimeExpensesEur + cost, 2),
    },
  };
}

function syncDailyRpRate(state: GameState): GameState {
  const dailyRpRate = getResearcherDailyRpRate(state);
  if (state.research.dailyRpRate === dailyRpRate) return state;
  return {
    ...state,
    research: {
      ...state.research,
      dailyRpRate,
    },
  };
}

function isSpecPartResearchLocked(state: GameState, componentId: string): boolean {
  const part = getComponentById(componentId);
  if (!part) return true;
  if (part.requiresResearchId && !hasResearch(state, part.requiresResearchId)) {
    return true;
  }
  return !isComponentUnlockedByResearch(state, componentId);
}

function priceMissingPartsEur(
  state: GameState,
  missing: Array<{ componentId: string; quantity: number }>,
): number {
  let total = 0;
  for (const entry of missing) {
    const part = getComponentById(entry.componentId);
    if (!part) continue;
    total += getEffectiveComponentPrice(state, part) * entry.quantity;
  }
  return roundTo(total, 2);
}

export function generateCandidatePool(state: GameState, count?: number): GameState {
  let rng = state.rng;
  let poolSize: number;

  if (count !== undefined && Number.isFinite(count)) {
    poolSize = Math.max(1, Math.floor(count));
  } else {
    const roll = randomInt(
      rng,
      SIM_CONSTANTS.CANDIDATE_POOL_MIN,
      SIM_CONSTANTS.CANDIDATE_POOL_MAX,
    );
    rng = roll.next;
    poolSize = roll.value;
  }

  const generated = generateDeterministicCandidates(
    rng,
    state.clock.day,
    state.nextIds.candidate,
    poolSize,
  );

  return {
    ...state,
    rng: generated.nextRng,
    candidatePool: generated.candidates,
    candidateRefreshDay: state.clock.day + SIM_CONSTANTS.CANDIDATE_REFRESH_DAYS,
    nextIds: {
      ...state.nextIds,
      candidate: generated.nextCandidateCounter,
    },
  };
}

export function refreshCandidates(state: GameState): ActionResult {
  const feeEur = SIM_CONSTANTS.CANDIDATE_REFRESH_FEE_EUR;
  if (state.economy.balanceEur < feeEur) {
    return { state, ok: false, errorCode: 'error.insufficientFunds' };
  }

  let nextState = recordSalaryExpense(state, feeEur);
  nextState = generateCandidatePool(nextState);
  return { state: nextState, ok: true };
}

export function hireEmployee(
  state: GameState,
  candidateId: string,
  facilityId?: FacilityId,
): ActionResult {
  const candidate = state.candidatePool.find((c) => c.id === candidateId);
  if (!candidate) {
    return { state, ok: false, errorCode: 'error.candidateNotFound' };
  }

  const targetFacilityId = facilityId ?? state.activeFacilityId;
  const facility = state.facilities[targetFacilityId];
  if (!facility || !facility.unlocked) {
    return { state, ok: false, errorCode: 'error.facilityLocked' };
  }

  const feeEur = roundTo(
    Number.isFinite(candidate.hiringFeeEur)
      ? candidate.hiringFeeEur
      : candidate.monthlySalaryEur * SIM_CONSTANTS.HIRING_FEE_RATIO,
    2,
  );

  if (state.economy.balanceEur < feeEur) {
    return { state, ok: false, errorCode: 'error.insufficientFunds' };
  }

  const employee: EmployeeInstance = {
    id: `emp_${state.nextIds.employee}`,
    name: candidate.name,
    role: candidate.role,
    seniority: candidate.seniority,
    stars: candidate.stars,
    experience: candidate.experience,
    productivity: candidate.productivity,
    monthlySalaryEur: candidate.monthlySalaryEur,
    motivation: 75,
    loyalty: 70,
    assignedFacilityId: targetFacilityId,
    assignedProjectId: null,
    trainingCourseDaysLeft: 0,
    resignationWarningDays: 0,
    avatarSeed: candidate.avatarSeed,
    hiredAtDay: state.clock.day,
  };

  let nextState: GameState = {
    ...state,
    employees: [...state.employees, employee],
    candidatePool: state.candidatePool.filter((c) => c.id !== candidateId),
    nextIds: {
      ...state.nextIds,
      employee: state.nextIds.employee + 1,
    },
  };

  nextState = recordSalaryExpense(nextState, feeEur);
  nextState = syncDailyRpRate(nextState);
  nextState = pushNotification(nextState, {
    severity: 'success',
    type: 'staff',
    code: 'notif.employeeHired',
    params: { name: employee.name, role: employee.role },
  });

  return { state: nextState, ok: true };
}

export function fireEmployee(state: GameState, employeeId: string): ActionResult {
  const employee = state.employees.find((e) => e.id === employeeId);
  if (!employee) {
    return { state, ok: false, errorCode: 'error.employeeNotFound' };
  }

  const severanceEur = roundTo(
    employee.monthlySalaryEur * SIM_CONSTANTS.SEVERANCE_PAY_RATIO,
    2,
  );

  let nextState: GameState = {
    ...state,
    employees: state.employees.filter((e) => e.id !== employeeId),
  };

  nextState = recordSalaryExpense(nextState, severanceEur);
  nextState = syncDailyRpRate(nextState);
  nextState = pushNotification(nextState, {
    severity: 'info',
    type: 'staff',
    code: 'notif.employeeFired',
    params: { name: employee.name, severance: Math.round(severanceEur) },
  });

  return { state: nextState, ok: true };
}

export function giveEmployeeBonus(
  state: GameState,
  employeeId: string,
  amountEur: number = SIM_CONSTANTS.DEFAULT_BONUS_EUR,
): ActionResult {
  const employee = state.employees.find((e) => e.id === employeeId);
  if (!employee) {
    return { state, ok: false, errorCode: 'error.employeeNotFound' };
  }

  const bonus = roundTo(amountEur, 2);
  if (!Number.isFinite(bonus) || bonus <= 0) {
    return { state, ok: false, errorCode: 'error.invalidAmount' };
  }

  if (state.economy.balanceEur < bonus) {
    return { state, ok: false, errorCode: 'error.insufficientFunds' };
  }

  const scale = clamp(bonus / SIM_CONSTANTS.DEFAULT_BONUS_EUR, 0.5, 2.0);
  const motivationGain = roundTo(18 * scale, 1);
  const loyaltyGain = roundTo(6 * scale, 1);

  let nextState: GameState = {
    ...state,
    employees: state.employees.map((emp) => {
      if (emp.id !== employeeId) return emp;
      const motivation = clamp(roundTo(emp.motivation + motivationGain, 2), 0, 100);
      const loyalty = clamp(roundTo(emp.loyalty + loyaltyGain, 2), 0, 100);
      return {
        ...emp,
        motivation,
        loyalty,
        resignationWarningDays:
          motivation < 25 && loyalty < 20 ? emp.resignationWarningDays : 0,
      };
    }),
  };

  nextState = recordSalaryExpense(nextState, bonus);
  nextState = syncDailyRpRate(nextState);
  nextState = pushNotification(nextState, {
    severity: 'success',
    type: 'staff',
    code: 'notif.employeeBonusGiven',
    params: { name: employee.name, amount: Math.round(bonus) },
  });

  return { state: nextState, ok: true };
}

export function raiseEmployeeSalary(state: GameState, employeeId: string): ActionResult {
  const employee = state.employees.find((e) => e.id === employeeId);
  if (!employee) {
    return { state, ok: false, errorCode: 'error.employeeNotFound' };
  }

  let nextState: GameState = {
    ...state,
    employees: state.employees.map((emp) => {
      if (emp.id !== employeeId) return emp;
      const motivation = clamp(roundTo(emp.motivation + 12, 2), 0, 100);
      const loyalty = clamp(roundTo(emp.loyalty + 20, 2), 0, 100);
      return {
        ...emp,
        monthlySalaryEur: roundTo(emp.monthlySalaryEur * 1.1, 2),
        motivation,
        loyalty,
        resignationWarningDays:
          motivation < 25 && loyalty < 20 ? emp.resignationWarningDays : 0,
      };
    }),
  };

  nextState = syncDailyRpRate(nextState);
  return { state: nextState, ok: true };
}

export function trainEmployee(state: GameState, employeeId: string): ActionResult {
  const employee = state.employees.find((e) => e.id === employeeId);
  if (!employee) {
    return { state, ok: false, errorCode: 'error.employeeNotFound' };
  }

  if (employee.trainingCourseDaysLeft > 0) {
    return { state, ok: false, errorCode: 'error.employeeAlreadyTraining' };
  }

  const costEur = SIM_CONSTANTS.TRAINING_COURSE_COST_EUR;
  if (state.economy.balanceEur < costEur) {
    return { state, ok: false, errorCode: 'error.insufficientFunds' };
  }

  let nextState: GameState = {
    ...state,
    employees: state.employees.map((emp) =>
      emp.id === employeeId
        ? { ...emp, trainingCourseDaysLeft: SIM_CONSTANTS.TRAINING_COURSE_DAYS }
        : emp,
    ),
  };

  nextState = recordSalaryExpense(nextState, costEur);
  nextState = syncDailyRpRate(nextState);
  return { state: nextState, ok: true };
}

export function assignEmployeeFacility(
  state: GameState,
  employeeId: string,
  facilityId: FacilityId,
): ActionResult {
  const employee = state.employees.find((e) => e.id === employeeId);
  if (!employee) {
    return { state, ok: false, errorCode: 'error.employeeNotFound' };
  }

  const facility = state.facilities[facilityId];
  if (!facility || !facility.unlocked) {
    return { state, ok: false, errorCode: 'error.facilityLocked' };
  }

  return {
    state: {
      ...state,
      employees: state.employees.map((emp) =>
        emp.id === employeeId ? { ...emp, assignedFacilityId: facilityId } : emp,
      ),
    },
    ok: true,
  };
}

export function assignEmployeeProject(
  state: GameState,
  employeeId: string,
  projectId: string | null,
): ActionResult {
  const employee = state.employees.find((e) => e.id === employeeId);
  if (!employee) {
    return { state, ok: false, errorCode: 'error.employeeNotFound' };
  }

  if (projectId !== null && !state.models.some((m) => m.id === projectId)) {
    return { state, ok: false, errorCode: 'error.invalidProject' };
  }

  return {
    state: {
      ...state,
      employees: state.employees.map((emp) =>
        emp.id === employeeId ? { ...emp, assignedProjectId: projectId } : emp,
      ),
    },
    ok: true,
  };
}

export function setAutomationSettings(
  state: GameState,
  settings: Partial<
    Pick<
      AutomationSettings,
      'autoRepairEnabled' | 'autoMaintainThreshold' | 'dailyAutoBudgetEur'
    >
  >,
): ActionResult {
  const nextAutoRepair =
    settings.autoRepairEnabled !== undefined
      ? Boolean(settings.autoRepairEnabled)
      : state.automation.autoRepairEnabled;

  const nextThreshold =
    settings.autoMaintainThreshold !== undefined &&
    Number.isFinite(settings.autoMaintainThreshold)
      ? clamp(Math.round(settings.autoMaintainThreshold), 0, 99)
      : state.automation.autoMaintainThreshold;

  const nextDailyBudget =
    settings.dailyAutoBudgetEur !== undefined &&
    Number.isFinite(settings.dailyAutoBudgetEur)
      ? Math.max(0, roundTo(settings.dailyAutoBudgetEur, 2))
      : state.automation.dailyAutoBudgetEur;

  return {
    state: {
      ...state,
      automation: {
        ...state.automation,
        autoRepairEnabled: nextAutoRepair,
        autoMaintainThreshold: nextThreshold,
        dailyAutoBudgetEur: nextDailyBudget,
      },
    },
    ok: true,
  };
}

export function enqueueAutoBuild(
  state: GameState,
  params: {
    templateId: string;
    facilityId: FacilityId;
    targetRackId: string;
    quantity: number;
    buyMissingParts?: boolean;
  },
): ActionResult {
  const facility = state.facilities[params.facilityId];
  if (!facility || !facility.unlocked) {
    return { state, ok: false, errorCode: 'error.facilityLocked' };
  }

  const hasBatchResearch = state.research.unlockedNodeIds.includes('auto_batch_assembly');
  const hasHardwareEng = state.employees.some((emp) => emp.role === 'hardware_eng');
  if (!hasBatchResearch && !hasHardwareEng) {
    return { state, ok: false, errorCode: 'error.autoBuildLocked' };
  }

  const template = state.templates.find((t) => t.id === params.templateId);
  if (!template) {
    return { state, ok: false, errorCode: 'error.invalidBuild' };
  }

  const evalResult = evaluateServerBuild(template.spec);
  if (!evalResult.valid) {
    return { state, ok: false, errorCode: 'error.invalidBuild' };
  }

  const rack = state.racks.find(
    (r) => r.id === params.targetRackId && r.facilityId === params.facilityId,
  );
  if (!rack) {
    return { state, ok: false, errorCode: 'error.invalidRack' };
  }

  const qty = Math.floor(params.quantity);
  if (!Number.isFinite(qty) || qty < 1) {
    return { state, ok: false, errorCode: 'error.invalidQuantity' };
  }

  const order: AutoBuildOrder = {
    id: `build_${state.nextIds.buildOrder}`,
    templateId: template.id,
    facilityId: params.facilityId,
    targetRackId: rack.id,
    remainingCount: qty,
    buyMissingParts: Boolean(params.buyMissingParts),
    createdAtDay: state.clock.day,
  };

  return {
    state: {
      ...state,
      automation: {
        ...state.automation,
        buildQueue: [...state.automation.buildQueue, order],
      },
      nextIds: {
        ...state.nextIds,
        buildOrder: state.nextIds.buildOrder + 1,
      },
    },
    ok: true,
  };
}

export function cancelAutoBuild(state: GameState, orderId: string): ActionResult {
  const exists = state.automation.buildQueue.some((o) => o.id === orderId);
  if (!exists) {
    return { state, ok: false, errorCode: 'error.orderNotFound' };
  }

  return {
    state: {
      ...state,
      automation: {
        ...state.automation,
        buildQueue: state.automation.buildQueue.filter((o) => o.id !== orderId),
      },
    },
    ok: true,
  };
}

export function stepAutoBuildQueue(state: GameState, maxBudgetEur?: number): GameState {
  if (state.automation.buildQueue.length === 0) return state;

  let nextState = state;
  let budgetRemaining =
    maxBudgetEur !== undefined
      ? Math.max(0, roundTo(maxBudgetEur, 2))
      : Math.max(
          0,
          roundTo(
            state.automation.dailyAutoBudgetEur - state.economy.dayAccumulator.maintenanceCostEur,
            2,
          ),
        );

  const remainingSlots: Partial<Record<FacilityId, number>> = {};
  for (const facId of Object.keys(state.facilities) as FacilityId[]) {
    remainingSlots[facId] = getHardwareBuildCapacityForFacility(state, facId);
  }

  const nextQueue: AutoBuildOrder[] = [];

  for (const order of state.automation.buildQueue) {
    let remaining = order.remainingCount;
    const facility = nextState.facilities[order.facilityId];
    const template = nextState.templates.find((t) => t.id === order.templateId);
    const rack = nextState.racks.find(
      (r) => r.id === order.targetRackId && r.facilityId === order.facilityId,
    );

    // Drop orders pointing at deleted templates or racks so the queue never stalls forever.
    if (!template || !rack) {
      continue;
    }

    if (!facility || !facility.unlocked) {
      nextQueue.push(order);
      continue;
    }

    const evalResult = evaluateServerBuild(template.spec);
    if (!evalResult.valid) {
      continue;
    }

    const parts = getSpecPartList(template.spec);
    const allPartsValid = parts.every((p) => Boolean(getComponentById(p.componentId)));
    if (!allPartsValid) {
      continue;
    }

    if (parts.some((p) => isSpecPartResearchLocked(nextState, p.componentId))) {
      nextQueue.push(order);
      continue;
    }

    const requiredU = getServerRackUnits(template.spec);

    while (remaining > 0 && (remainingSlots[order.facilityId] ?? 0) > 0) {
      if (getRackUsedUnits(nextState, rack.id) + requiredU > rack.capacityU) {
        break;
      }

      const { missing } = calculateMissingParts(
        template.spec,
        nextState.inventory,
      );

      if (missing.length > 0 && !order.buyMissingParts) {
        break;
      }

      const discountedCost = missing.length > 0 ? priceMissingPartsEur(nextState, missing) : 0;

      if (discountedCost > budgetRemaining || discountedCost > nextState.economy.balanceEur) {
        break;
      }

      const nextInventory = { ...nextState.inventory };
      for (const part of parts) {
        const owned = nextInventory[part.componentId] ?? 0;
        const left = owned - part.quantity;
        if (left > 0) {
          nextInventory[part.componentId] = left;
        } else {
          delete nextInventory[part.componentId];
        }
      }

      const serverId = `srv_${nextState.nextIds.server}`;
      const serverName = `${template.name}-${String(nextState.nextIds.server).padStart(3, '0')}`;
      const server = createServerInstanceRecord({
        id: serverId,
        name: serverName,
        templateId: template.id,
        facilityId: order.facilityId,
        rackId: rack.id,
        spec: template.spec,
        stats: evalResult.stats,
        createdAtDay: nextState.clock.day,
      });

      nextState = {
        ...nextState,
        inventory: nextInventory,
        servers: [...nextState.servers, server],
        racks: nextState.racks.map((r) =>
          r.id === rack.id ? { ...r, serverIds: [...r.serverIds, serverId] } : r,
        ),
        economy: {
          ...nextState.economy,
          balanceEur: roundTo(nextState.economy.balanceEur - discountedCost, 2),
          dayAccumulator: {
            ...nextState.economy.dayAccumulator,
            capexEur: roundTo(nextState.economy.dayAccumulator.capexEur + discountedCost, 2),
          },
          lifetimeExpensesEur: roundTo(
            nextState.economy.lifetimeExpensesEur + discountedCost,
            2,
          ),
        },
        nextIds: {
          ...nextState.nextIds,
          server: nextState.nextIds.server + 1,
        },
        flags: {
          ...nextState.flags,
          firstServerBuilt: true,
        },
      };

      nextState = pushNotification(nextState, {
        severity: 'success',
        type: 'hardware',
        code: 'notif.autoBuildCompleted',
        params: { name: serverName },
      });

      remaining -= 1;
      budgetRemaining = roundTo(budgetRemaining - discountedCost, 2);
      remainingSlots[order.facilityId] = (remainingSlots[order.facilityId] ?? 1) - 1;
    }

    if (remaining > 0) {
      nextQueue.push({
        ...order,
        remainingCount: remaining,
      });
    }
  }

  return {
    ...nextState,
    automation: {
      ...nextState.automation,
      buildQueue: nextQueue,
    },
  };
}

export function stepStaffAutomation(state: GameState): GameState {
  let nextState = state;
  const hasPredictiveMaint = nextState.research.unlockedNodeIds.includes('auto_predictive_maint');
  const repairDiscountMult = 1 - SIM_CONSTANTS.TECH_AUTO_REPAIR_DISCOUNT;
  const maintainDiscountMult = hasPredictiveMaint ? repairDiscountMult : 1;

  const manualThreshold = nextState.automation.autoMaintainThreshold;
  const effectiveMaintainThreshold =
    manualThreshold > 0
      ? manualThreshold
      : hasPredictiveMaint
        ? PREDICTIVE_CRITICAL_WEAR_THRESHOLD
        : 0;

  let budgetRemaining = Math.max(
    0,
    roundTo(
      nextState.automation.dailyAutoBudgetEur -
        nextState.economy.dayAccumulator.maintenanceCostEur,
      2,
    ),
  );

  // 1. Auto-repair faulted servers in facilities staffed with an active maintenance_tech.
  if (nextState.automation.autoRepairEnabled) {
    for (const server of nextState.servers) {
      if (server.status !== 'faulted') continue;
      if (!hasMaintenanceTechInFacility(nextState, server.facilityId)) continue;

      const costEur = roundTo(
        getRepairCostEur(server.stats.buildCostEur) * repairDiscountMult,
        2,
      );
      if (costEur > budgetRemaining || costEur > nextState.economy.balanceEur) continue;

      nextState = {
        ...nextState,
        servers: nextState.servers.map((s) =>
          s.id === server.id ? { ...s, wear: 0, status: 'ok' as const } : s,
        ),
      };
      nextState = recordMaintenanceExpense(nextState, costEur);
      budgetRemaining = roundTo(budgetRemaining - costEur, 2);
      nextState = pushNotification(nextState, {
        severity: 'info',
        type: 'staff',
        code: 'notif.autoRepairDone',
        params: { name: server.name, cost: Math.round(costEur) },
      });
    }
  }

  // 2. Preventive auto-maintenance when wear crosses threshold (or critical guard with predictive R&D).
  if (effectiveMaintainThreshold > 0) {
    for (const server of nextState.servers) {
      if (server.status === 'faulted') continue;
      if (server.wear < effectiveMaintainThreshold) continue;
      if (!hasMaintenanceTechInFacility(nextState, server.facilityId)) continue;

      const costEur = roundTo(
        getMaintenanceCostEur(server.stats.buildCostEur) * maintainDiscountMult,
        2,
      );
      if (costEur > budgetRemaining || costEur > nextState.economy.balanceEur) continue;

      nextState = {
        ...nextState,
        servers: nextState.servers.map((s) =>
          s.id === server.id
            ? {
                ...s,
                wear: Math.max(0, roundTo(s.wear - PREVENTIVE_MAINTENANCE_WEAR_DROP, 2)),
                status: 'ok' as const,
              }
            : s,
        ),
      };
      nextState = recordMaintenanceExpense(nextState, costEur);
      budgetRemaining = roundTo(budgetRemaining - costEur, 2);
    }
  }

  return nextState;
}

export function stepStaffDaily(state: GameState): GameState {
  let nextState = state;
  const lowCash = nextState.flags.liquidityCrisisActive || nextState.economy.balanceEur < 0;

  const activeServerCounts: Partial<Record<FacilityId, number>> = {};
  const techStaffCounts: Partial<Record<FacilityId, number>> = {};

  for (const server of nextState.servers) {
    if (server.workload === 'idle' || server.status === 'faulted') continue;
    activeServerCounts[server.facilityId] = (activeServerCounts[server.facilityId] ?? 0) + 1;
  }

  for (const emp of nextState.employees) {
    if (emp.role === 'hardware_eng' || emp.role === 'ai_eng' || emp.role === 'maintenance_tech') {
      techStaffCounts[emp.assignedFacilityId] = (techStaffCounts[emp.assignedFacilityId] ?? 0) + 1;
    }
  }

  const pendingNotifications: Array<{
    severity: 'success' | 'danger';
    code: string;
    params: Record<string, string | number>;
  }> = [];

  const survivingEmployees: EmployeeInstance[] = [];

  for (const emp of nextState.employees) {
    let trainingCourseDaysLeft = emp.trainingCourseDaysLeft;
    let experience = emp.experience;
    let productivity = emp.productivity;
    let motivation = emp.motivation;
    let loyalty = emp.loyalty;
    let resignationWarningDays = emp.resignationWarningDays;

    if (trainingCourseDaysLeft > 0) {
      trainingCourseDaysLeft -= 1;
      if (trainingCourseDaysLeft === 0) {
        experience = clamp(roundTo(experience + 12, 2), 0, 100);
        productivity = clamp(roundTo(productivity + 0.12, 2), 0.7, 1.6);
        motivation = clamp(roundTo(motivation + 5, 2), 0, 100);
        pendingNotifications.push({
          severity: 'success',
          code: 'notif.employeeTrainingDone',
          params: { name: emp.name },
        });
      }
    }

    const facility = nextState.facilities[emp.assignedFacilityId];
    const facTemp = facility?.telemetry.temperatureC ?? SIM_CONSTANTS.COOLING_NOMINAL_AMBIENT_C;
    const overheated = facTemp > 34;
    const overloaded =
      Boolean(facility?.telemetry.powerOverloaded) ||
      ((activeServerCounts[emp.assignedFacilityId] ?? 0) >= 6 &&
        (techStaffCounts[emp.assignedFacilityId] ?? 0) <= 1);
    const comfortable = facTemp <= 28 && !lowCash && !overloaded;

    if (overheated) {
      motivation -= 3;
      loyalty -= 1.5;
    }
    if (lowCash) {
      motivation -= 3;
      loyalty -= 1.5;
    }
    if (overloaded) {
      motivation -= 1;
    }
    if (comfortable) {
      motivation += (COMFORTABLE_MOTIVATION_TARGET - motivation) * 0.1;
      if (motivation >= 60) {
        loyalty += 0.2;
      }
    }

    experience = clamp(roundTo(experience + 0.4, 2), 0, 100);
    motivation = clamp(roundTo(motivation, 2), 0, 100);
    loyalty = clamp(roundTo(loyalty, 2), 0, 100);

    if (motivation < 25 && loyalty < 20) {
      if (resignationWarningDays === 0) {
        resignationWarningDays = RESIGNATION_WARNING_DAYS;
        pendingNotifications.push({
          severity: 'danger',
          code: 'notif.employeeResignationRisk',
          params: { name: emp.name, days: RESIGNATION_WARNING_DAYS },
        });
      } else {
        resignationWarningDays -= 1;
        if (resignationWarningDays <= 0) {
          pendingNotifications.push({
            severity: 'danger',
            code: 'notif.employeeResigned',
            params: { name: emp.name },
          });
          continue;
        }
      }
    } else {
      resignationWarningDays = 0;
    }

    survivingEmployees.push({
      ...emp,
      experience,
      productivity,
      motivation,
      loyalty,
      trainingCourseDaysLeft,
      resignationWarningDays,
    });
  }

  nextState = {
    ...nextState,
    employees: survivingEmployees,
  };

  for (const notif of pendingNotifications) {
    nextState = pushNotification(nextState, {
      severity: notif.severity,
      type: 'staff',
      code: notif.code,
      params: notif.params,
    });
  }

  const dailyRepGain = getSalesWeeklyReputationGain(nextState) / 7;
  if (dailyRepGain > 0) {
    nextState = {
      ...nextState,
      reputation: clamp(roundTo(nextState.reputation + dailyRepGain, 3), 0, 100),
    };
  }

  nextState = syncDailyRpRate(nextState);

  if (nextState.clock.day >= nextState.candidateRefreshDay) {
    nextState = generateCandidatePool(nextState);
  }

  if (nextState.automation.buildQueue.length > 0) {
    nextState = stepAutoBuildQueue(nextState);
  }

  return nextState;
}

export const staffEngine: StaffEngine = {
  generateCandidatePool,
  stepStaffDaily,
  stepStaffAutomation,
};
