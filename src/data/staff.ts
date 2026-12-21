import type {
  EmployeeRole,
  EmployeeRoleDef,
  EmployeeSeniority,
  EmployeeSeniorityDef,
} from '@/sim/types';

export const EMPLOYEE_ROLE_DEFS: readonly EmployeeRoleDef[] = [
  {
    id: 'hardware_eng',
    nameKey: 'staff.role.hardware_eng.name',
    descriptionKey: 'staff.role.hardware_eng.desc',
    baseSalaryMinEur: 3200,
    baseSalaryMaxEur: 6200,
    color: '#F59E0B',
    spriteKey: 'staff_hardware_eng',
  },
  {
    id: 'ai_eng',
    nameKey: 'staff.role.ai_eng.name',
    descriptionKey: 'staff.role.ai_eng.desc',
    baseSalaryMinEur: 3800,
    baseSalaryMaxEur: 7400,
    color: '#06B6D4',
    spriteKey: 'staff_ai_eng',
  },
  {
    id: 'researcher',
    nameKey: 'staff.role.researcher.name',
    descriptionKey: 'staff.role.researcher.desc',
    baseSalaryMinEur: 4200,
    baseSalaryMaxEur: 8200,
    color: '#A855F7',
    spriteKey: 'staff_researcher',
  },
  {
    id: 'data_scientist',
    nameKey: 'staff.role.data_scientist.name',
    descriptionKey: 'staff.role.data_scientist.desc',
    baseSalaryMinEur: 3600,
    baseSalaryMaxEur: 6800,
    color: '#3B82F6',
    spriteKey: 'staff_data_scientist',
  },
  {
    id: 'maintenance_tech',
    nameKey: 'staff.role.maintenance_tech.name',
    descriptionKey: 'staff.role.maintenance_tech.desc',
    baseSalaryMinEur: 2800,
    baseSalaryMaxEur: 5200,
    color: '#EAB308',
    spriteKey: 'staff_maintenance_tech',
  },
  {
    id: 'sales',
    nameKey: 'staff.role.sales.name',
    descriptionKey: 'staff.role.sales.desc',
    baseSalaryMinEur: 3000,
    baseSalaryMaxEur: 5800,
    color: '#10B981',
    spriteKey: 'staff_sales',
  },
] as const;

export const EMPLOYEE_SENIORITY_DEFS: readonly EmployeeSeniorityDef[] = [
  {
    id: 'junior',
    nameKey: 'staff.seniority.junior',
    salaryMultiplier: 0.0,
    starsRange: [1, 2],
    experienceRange: [5, 25],
    productivityRange: [0.75, 0.95],
  },
  {
    id: 'mid',
    nameKey: 'staff.seniority.mid',
    salaryMultiplier: 0.35,
    starsRange: [2, 3],
    experienceRange: [26, 52],
    productivityRange: [0.95, 1.15],
  },
  {
    id: 'senior',
    nameKey: 'staff.seniority.senior',
    salaryMultiplier: 0.72,
    starsRange: [3, 4],
    experienceRange: [53, 78],
    productivityRange: [1.15, 1.38],
  },
  {
    id: 'lead',
    nameKey: 'staff.seniority.lead',
    salaryMultiplier: 1.0,
    starsRange: [4, 5],
    experienceRange: [79, 95],
    productivityRange: [1.35, 1.55],
  },
] as const;

export const EMPLOYEE_ROLE_EFFECT_CAPS = {
  aiEngSpeedBonusPerEmployee: [0.08, 0.12, 0.16, 0.2] as const,
  aiEngSpeedBonusCap: 0.65,
  aiEngInferenceEfficiencyPerLevel: 0.03,
  hardwareEngWearReduction: [0.08, 0.11, 0.14, 0.18] as const,
  hardwareEngDailyBuilds: [1, 1, 2, 3] as const,
  researcherDailyRp: [8, 12, 17, 22] as const,
  researcherQualityBonusPerActive: [1, 1.5, 2, 3] as const,
  researcherQualityBonusCap: 6,
  dataScientistDatasetQualityBonus: [0.04, 0.06, 0.08, 0.1] as const,
  dataScientistDatasetQualityCap: 0.2,
  dataScientistDatasetDiscount: 0.1,
  dataScientistDatasetDiscountCap: 0.25,
  salesOfferPayoutBonus: [0.08, 0.12, 0.16, 0.2] as const,
  salesOfferPayoutCap: 0.35,
  salesWeeklyReputationPerActive: 0.5,
} as const;

export const EMPLOYEE_FIRST_NAMES: readonly string[] = [
  'Lucía',
  'Martín',
  'Sofía',
  'Diego',
  'Elena',
  'Carlos',
  'Valeria',
  'Adrián',
  'Marta',
  'Javier',
  'Paula',
  'Hugo',
  'Clara',
  'Sergio',
  'Irene',
  'Álvaro',
  'Nuria',
  'Daniel',
  'Laura',
  'Pablo',
  'Sara',
  'Alejandro',
  'Beatriz',
  'Mateo',
] as const;

export const EMPLOYEE_LAST_NAMES: readonly string[] = [
  'Navarro',
  'Ramos',
  'Ortega',
  'Delgado',
  'Serrano',
  'Molina',
  'Vega',
  'Herrera',
  'Castillo',
  'Giménez',
  'Pascual',
  'Soler',
  'Bautista',
  'Cano',
  'Vidal',
  'Campos',
  'Marín',
  'Rubio',
  'Ferrer',
  'Rivas',
] as const;

const ROLE_MAP = new Map<EmployeeRole, EmployeeRoleDef>(
  EMPLOYEE_ROLE_DEFS.map((r) => [r.id, r]),
);

const SENIORITY_MAP = new Map<EmployeeSeniority, EmployeeSeniorityDef>(
  EMPLOYEE_SENIORITY_DEFS.map((s) => [s.id, s]),
);

export function getEmployeeRoleDef(role: EmployeeRole): EmployeeRoleDef {
  const def = ROLE_MAP.get(role);
  if (!def) {
    throw new Error(`Unknown employee role: ${role}`);
  }
  return def;
}

export function getEmployeeSeniorityDef(seniority: EmployeeSeniority): EmployeeSeniorityDef {
  const def = SENIORITY_MAP.get(seniority);
  if (!def) {
    throw new Error(`Unknown employee seniority: ${seniority}`);
  }
  return def;
}
