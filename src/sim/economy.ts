import { getComponentById } from '@/data/components';
import { getDatasetById } from '@/data/datasets';
import { getFacilityDefById } from '@/data/facilities';
import { computeLoanTerms, getLoanOfferById, isLoanOfferEligible } from '@/data/loans';
import { getEffectiveComponentPrice, getEffectiveDatasetPrice } from './availability';
import { SIM_CONSTANTS } from './contracts';
import type { EconomyEngine } from './contracts';
import { getActiveEventModifiers } from './events';
import { pushNotification, roundTo } from './notifications';
import { getResearchModifiers, hasResearch, isDatasetUnlockedByResearch } from './research';
import { computeDailyPayrollEur } from './staff';
import type {
  ActionResult,
  ActiveLoan,
  DailyFinanceRecord,
  FacilityId,
  GameFlags,
  GameState,
} from './types';

const FACILITY_UNLOCK_FLAGS: Partial<Record<FacilityId, keyof GameFlags>> = {
  'nave-b1': 'secondFacilityUnlocked',
  'office-c': 'thirdFacilityUnlocked',
  'metro-dc': 'metroDcUnlocked',
  'campus-hq': 'campusHqUnlocked',
};

const T4_GPU_MAINTENANCE_EXTRA_RATE = 0.0004;
const T5_GPU_MAINTENANCE_EXTRA_RATE = 0.0008;

function computeDailyAutoMaintenanceEur(state: GameState): number {
  let total = 0;
  for (const server of state.servers) {
    if (server.status === 'faulted') continue;
    total += server.stats.buildCostEur * state.economy.maintenanceDailyRate;

    const gpu = getComponentById(server.spec.gpuId);
    if (!gpu || gpu.slot !== 'gpu') continue;
    const gpuCount = Math.max(0, Math.floor(server.spec.gpuCount || 0));
    if (gpu.tier >= 5) {
      total += gpu.priceEur * gpuCount * T5_GPU_MAINTENANCE_EXTRA_RATE;
    } else if (gpu.tier >= 4) {
      total += gpu.priceEur * gpuCount * T4_GPU_MAINTENANCE_EXTRA_RATE;
    }
  }
  return roundTo(total, 2);
}

function unlockFlagsForFacility(facilityId: FacilityId): Partial<GameFlags> {
  const flagKey = FACILITY_UNLOCK_FLAGS[facilityId];
  if (!flagKey) return {};
  return { [flagKey]: true };
}

function emptyDayAccumulator() {
  return {
    apiRevenueEur: 0,
    contractsRevenueEur: 0,
    hardwareSalesEur: 0,
    electricityCostEur: 0,
    maintenanceCostEur: 0,
    rentCostEur: 0,
    salaryCostEur: 0,
    researchCostEur: 0,
    loanPaymentEur: 0,
    capexEur: 0,
    kwhConsumed: 0,
    pueSum: 0,
    pueSamples: 0,
  };
}

export function accumulateTickElectricity(state: GameState): GameState {
  let totalPowerKw = 0;
  let pueSum = 0;
  let unlockedCount = 0;

  for (const facId of Object.keys(state.facilities) as FacilityId[]) {
    const facility = state.facilities[facId];
    if (!facility.unlocked) continue;
    totalPowerKw += facility.telemetry.totalPowerKw;
    pueSum += facility.telemetry.pue;
    unlockedCount += 1;
  }

  const kwh = totalPowerKw * (1 / SIM_CONSTANTS.TICKS_PER_HOUR);
  const researchMods = getResearchModifiers(state);
  const eventMods = getActiveEventModifiers(state);
  const effectiveRate =
    state.economy.electricityRateEurPerKwh *
    researchMods.electricityRateMult *
    eventMods.electricityRateMult;
  const costEur = kwh * effectiveRate;
  const avgTickPue = unlockedCount > 0 ? pueSum / unlockedCount : 1.0;

  return {
    ...state,
    economy: {
      ...state.economy,
      dayAccumulator: {
        ...state.economy.dayAccumulator,
        kwhConsumed: state.economy.dayAccumulator.kwhConsumed + kwh,
        electricityCostEur: state.economy.dayAccumulator.electricityCostEur + costEur,
        pueSum: state.economy.dayAccumulator.pueSum + avgTickPue,
        pueSamples: state.economy.dayAccumulator.pueSamples + 1,
      },
    },
  };
}

export function closeMonthEconomy(state: GameState): GameState {
  let monthlyTotalEur = 0;

  for (const facId of Object.keys(state.facilities) as FacilityId[]) {
    const facility = state.facilities[facId];
    if (!facility.unlocked) continue;
    const def = getFacilityDefById(facId);
    monthlyTotalEur += def.monthlyRentEur + def.monthlyConnectivityEur;

    for (const upgradeId of facility.appliedUpgradeIds) {
      const upg = def.powerUpgrades.find((u) => u.id === upgradeId);
      if (upg?.extraMonthlyConnectivityEur) {
        monthlyTotalEur += upg.extraMonthlyConnectivityEur;
      }
    }
  }

  monthlyTotalEur = roundTo(monthlyTotalEur, 2);

  let nextState: GameState = {
    ...state,
    economy: {
      ...state.economy,
      balanceEur: roundTo(state.economy.balanceEur - monthlyTotalEur, 2),
      dayAccumulator: {
        ...state.economy.dayAccumulator,
        rentCostEur: roundTo(state.economy.dayAccumulator.rentCostEur + monthlyTotalEur, 2),
      },
      lifetimeExpensesEur: roundTo(state.economy.lifetimeExpensesEur + monthlyTotalEur, 2),
      daysSinceLastRent: 0,
    },
  };

  nextState = pushNotification(nextState, {
    severity: 'warning',
    type: 'economy',
    code: 'notif.monthlyRentPaid',
    params: { amount: Math.round(monthlyTotalEur) },
  });

  return nextState;
}

export function closeDayEconomy(state: GameState): GameState {
  const acc = state.economy.dayAccumulator;

  const dailyAutoMaintenanceEur = computeDailyAutoMaintenanceEur(state);
  const dailyPayrollEur = computeDailyPayrollEur(state);

  let dailyLoanInstallmentsEur = 0;
  const remainingLoans: ActiveLoan[] = [];
  const paidOffAmounts: number[] = [];

  for (const loan of state.economy.activeLoans) {
    if (loan.remainingBalanceEur <= 0 || loan.remainingInstallments <= 0) {
      continue;
    }
    const isFinalInstallment = loan.remainingInstallments <= 1;
    const dueEur = isFinalInstallment
      ? roundTo(loan.remainingBalanceEur, 2)
      : roundTo(Math.min(loan.dailyInstallmentEur, loan.remainingBalanceEur), 2);
    const nextBalance = roundTo(Math.max(0, loan.remainingBalanceEur - dueEur), 2);
    const nextInstallments = Math.max(0, loan.remainingInstallments - 1);

    dailyLoanInstallmentsEur = roundTo(dailyLoanInstallmentsEur + dueEur, 2);

    if (nextBalance <= 0.005 || nextInstallments === 0) {
      paidOffAmounts.push(roundTo(loan.totalRepayEur, 2));
    } else {
      remainingLoans.push({
        ...loan,
        remainingBalanceEur: nextBalance,
        remainingInstallments: nextInstallments,
      });
    }
  }

  const apiRevenueEur = roundTo(acc.apiRevenueEur, 2);
  const contractsRevenueEur = roundTo(acc.contractsRevenueEur, 2);
  const hardwareSalesEur = roundTo(acc.hardwareSalesEur, 2);
  const electricityCostEur = roundTo(acc.electricityCostEur, 2);
  const maintenanceCostEur = roundTo(acc.maintenanceCostEur + dailyAutoMaintenanceEur, 2);
  const rentCostEur = roundTo(acc.rentCostEur, 2);
  const salaryCostEur = roundTo(acc.salaryCostEur + dailyPayrollEur, 2);
  const researchCostEur = roundTo(acc.researchCostEur, 2);
  const loanPaymentEur = roundTo(acc.loanPaymentEur + dailyLoanInstallmentsEur, 2);
  const capexEur = roundTo(acc.capexEur, 2);
  const kwhConsumed = roundTo(acc.kwhConsumed, 2);
  const avgPue = acc.pueSamples > 0 ? roundTo(acc.pueSum / acc.pueSamples, 3) : 1.0;

  const operatingRevenue = apiRevenueEur + contractsRevenueEur;
  const operatingExpense =
    electricityCostEur + dailyAutoMaintenanceEur + dailyPayrollEur + dailyLoanInstallmentsEur;
  const balanceEur = roundTo(
    state.economy.balanceEur + operatingRevenue - operatingExpense,
    2,
  );

  const netProfitEur = roundTo(
    operatingRevenue -
      electricityCostEur -
      maintenanceCostEur -
      rentCostEur -
      salaryCostEur -
      researchCostEur -
      loanPaymentEur,
    2,
  );

  const record: DailyFinanceRecord = {
    day: state.clock.day,
    cashEndEur: balanceEur,
    apiRevenueEur,
    contractsRevenueEur,
    hardwareSalesEur,
    electricityCostEur,
    maintenanceCostEur,
    rentCostEur,
    salaryCostEur,
    researchCostEur,
    loanPaymentEur,
    capexEur,
    netProfitEur,
    kwhConsumed,
    avgPue,
    playerMarketSharePct: state.playerMarketSharePct,
  };

  const financeHistory = [...state.economy.financeHistory, record].slice(
    -SIM_CONSTANTS.MAX_FINANCE_HISTORY_DAYS,
  );

  const wasCrisis = state.flags.liquidityCrisisActive;
  const isCrisis = balanceEur < state.economy.bankruptcyWarningThresholdEur;

  let nextState: GameState = {
    ...state,
    economy: {
      ...state.economy,
      balanceEur,
      activeLoans: remainingLoans,
      dayAccumulator: emptyDayAccumulator(),
      lastDaySummary: record,
      financeHistory,
      lifetimeRevenueEur: roundTo(state.economy.lifetimeRevenueEur + operatingRevenue, 2),
      lifetimeExpensesEur: roundTo(
        state.economy.lifetimeExpensesEur + operatingExpense,
        2,
      ),
      daysSinceLastRent: state.economy.daysSinceLastRent + 1,
    },
    flags: {
      ...state.flags,
      liquidityCrisisActive: isCrisis,
    },
  };

  for (const paidAmount of paidOffAmounts) {
    nextState = pushNotification(nextState, {
      severity: 'success',
      type: 'economy',
      code: 'notif.loanPaidOff',
      params: { amount: paidAmount },
    });
  }

  if (isCrisis && !wasCrisis) {
    nextState = pushNotification(nextState, {
      severity: 'danger',
      type: 'economy',
      code: 'notif.liquidityCrisis',
      params: { balance: Math.round(balanceEur) },
    });
  }

  return nextState;
}

export function buyComponent(
  state: GameState,
  componentId: string,
  quantity: number,
): ActionResult {
  const comp = getComponentById(componentId);
  const qty = Math.floor(quantity);
  if (!comp || !Number.isFinite(qty) || qty <= 0) {
    return { state, ok: false, errorCode: 'error.invalidComponent' };
  }

  if (comp.requiresResearchId && !hasResearch(state, comp.requiresResearchId)) {
    return {
      state,
      ok: false,
      errorCode: 'error.researchLocked',
      errorParams: { nodeId: comp.requiresResearchId },
    };
  }

  const unitPrice = getEffectiveComponentPrice(state, comp);
  const totalCost = roundTo(unitPrice * qty, 2);
  if (state.economy.balanceEur < totalCost) {
    return { state, ok: false, errorCode: 'error.insufficientFunds' };
  }

  return {
    state: {
      ...state,
      inventory: {
        ...state.inventory,
        [componentId]: (state.inventory[componentId] ?? 0) + qty,
      },
      economy: {
        ...state.economy,
        balanceEur: roundTo(state.economy.balanceEur - totalCost, 2),
        dayAccumulator: {
          ...state.economy.dayAccumulator,
          capexEur: roundTo(state.economy.dayAccumulator.capexEur + totalCost, 2),
        },
        lifetimeExpensesEur: roundTo(state.economy.lifetimeExpensesEur + totalCost, 2),
      },
    },
    ok: true,
  };
}

export function sellComponent(
  state: GameState,
  componentId: string,
  quantity: number,
): ActionResult {
  const comp = getComponentById(componentId);
  const qty = Math.floor(quantity);
  if (!comp || !Number.isFinite(qty) || qty <= 0) {
    return { state, ok: false, errorCode: 'error.invalidComponent' };
  }

  const owned = state.inventory[componentId] ?? 0;
  if (owned < qty) {
    return { state, ok: false, errorCode: 'error.insufficientInventory' };
  }

  const saleEur = roundTo(comp.priceEur * qty * state.economy.hardwareResaleFactor, 2);
  const nextQty = owned - qty;
  const nextInventory = { ...state.inventory };
  if (nextQty > 0) {
    nextInventory[componentId] = nextQty;
  } else {
    delete nextInventory[componentId];
  }

  return {
    state: {
      ...state,
      inventory: nextInventory,
      economy: {
        ...state.economy,
        balanceEur: roundTo(state.economy.balanceEur + saleEur, 2),
        dayAccumulator: {
          ...state.economy.dayAccumulator,
          hardwareSalesEur: roundTo(state.economy.dayAccumulator.hardwareSalesEur + saleEur, 2),
        },
        lifetimeRevenueEur: roundTo(state.economy.lifetimeRevenueEur + saleEur, 2),
      },
    },
    ok: true,
  };
}

export function sellServer(state: GameState, serverId: string): ActionResult {
  const server = state.servers.find((s) => s.id === serverId);
  if (!server) {
    return { state, ok: false, errorCode: 'error.invalidComponent' };
  }

  const saleEur = roundTo(server.stats.buildCostEur * state.economy.hardwareResaleFactor, 2);

  return {
    state: {
      ...state,
      servers: state.servers.filter((s) => s.id !== serverId),
      racks: state.racks.map((r) =>
        r.id === server.rackId
          ? { ...r, serverIds: r.serverIds.filter((id) => id !== serverId) }
          : r,
      ),
      models: state.models.map((m) => ({
        ...m,
        assignedTrainingServerIds: m.assignedTrainingServerIds.filter((id) => id !== serverId),
        assignedInferenceServerIds: m.assignedInferenceServerIds.filter((id) => id !== serverId),
      })),
      economy: {
        ...state.economy,
        balanceEur: roundTo(state.economy.balanceEur + saleEur, 2),
        dayAccumulator: {
          ...state.economy.dayAccumulator,
          hardwareSalesEur: roundTo(state.economy.dayAccumulator.hardwareSalesEur + saleEur, 2),
        },
        lifetimeRevenueEur: roundTo(state.economy.lifetimeRevenueEur + saleEur, 2),
      },
    },
    ok: true,
  };
}

export function buyDataset(state: GameState, datasetId: string): ActionResult {
  const dataset = getDatasetById(datasetId);
  if (!dataset) {
    return { state, ok: false, errorCode: 'error.invalidComponent' };
  }

  if (!isDatasetUnlockedByResearch(state, datasetId)) {
    return {
      state,
      ok: false,
      errorCode: 'error.researchLocked',
      errorParams: { nodeId: dataset.requiresResearchId ?? datasetId },
    };
  }

  if (state.ownedDatasetIds.includes(datasetId)) {
    return { state, ok: false, errorCode: 'error.alreadyOwned' };
  }

  const effectivePrice = getEffectiveDatasetPrice(state, dataset);
  if (state.economy.balanceEur < effectivePrice) {
    return { state, ok: false, errorCode: 'error.insufficientFunds' };
  }

  return {
    state: {
      ...state,
      ownedDatasetIds: [...state.ownedDatasetIds, datasetId],
      economy: {
        ...state.economy,
        balanceEur: roundTo(state.economy.balanceEur - effectivePrice, 2),
        dayAccumulator: {
          ...state.economy.dayAccumulator,
          capexEur: roundTo(state.economy.dayAccumulator.capexEur + effectivePrice, 2),
        },
        lifetimeExpensesEur: roundTo(state.economy.lifetimeExpensesEur + effectivePrice, 2),
      },
    },
    ok: true,
  };
}

export function upgradeFacilityPower(
  state: GameState,
  facilityId: FacilityId,
  upgradeId: string,
): ActionResult {
  const facility = state.facilities[facilityId];
  if (!facility || !facility.unlocked) {
    return { state, ok: false, errorCode: 'error.facilityLocked' };
  }

  const def = getFacilityDefById(facilityId);
  const upgrade = def.powerUpgrades.find((u) => u.id === upgradeId);
  if (!upgrade) {
    return { state, ok: false, errorCode: 'error.invalidComponent' };
  }

  if (facility.appliedUpgradeIds.includes(upgradeId)) {
    return { state, ok: false, errorCode: 'error.alreadyOwned' };
  }

  if (state.economy.balanceEur < upgrade.costEur) {
    return { state, ok: false, errorCode: 'error.insufficientFunds' };
  }

  return {
    state: {
      ...state,
      facilities: {
        ...state.facilities,
        [facilityId]: {
          ...facility,
          maxPowerKw: Math.max(facility.maxPowerKw, upgrade.targetMaxPowerKw),
          appliedUpgradeIds: [...facility.appliedUpgradeIds, upgradeId],
        },
      },
      economy: {
        ...state.economy,
        balanceEur: roundTo(state.economy.balanceEur - upgrade.costEur, 2),
        dayAccumulator: {
          ...state.economy.dayAccumulator,
          capexEur: roundTo(state.economy.dayAccumulator.capexEur + upgrade.costEur, 2),
        },
        lifetimeExpensesEur: roundTo(state.economy.lifetimeExpensesEur + upgrade.costEur, 2),
      },
    },
    ok: true,
  };
}

export function buyFacility(state: GameState, facilityId: FacilityId): ActionResult {
  const facility = state.facilities[facilityId];
  if (!facility) {
    return { state, ok: false, errorCode: 'error.facilityLocked' };
  }

  if (facility.unlocked) {
    return { state, ok: false, errorCode: 'error.alreadyOwned' };
  }

  const def = getFacilityDefById(facilityId);
  if (state.economy.balanceEur < def.purchaseCostEur) {
    return { state, ok: false, errorCode: 'error.insufficientFunds' };
  }

  let nextState: GameState = {
    ...state,
    facilities: {
      ...state.facilities,
      [facilityId]: {
        ...facility,
        unlocked: true,
        purchasedAtDay: state.clock.day,
      },
    },
    economy: {
      ...state.economy,
      balanceEur: roundTo(state.economy.balanceEur - def.purchaseCostEur, 2),
      dayAccumulator: {
        ...state.economy.dayAccumulator,
        capexEur: roundTo(state.economy.dayAccumulator.capexEur + def.purchaseCostEur, 2),
      },
      lifetimeExpensesEur: roundTo(state.economy.lifetimeExpensesEur + def.purchaseCostEur, 2),
    },
    flags: {
      ...state.flags,
      ...unlockFlagsForFacility(facilityId),
    },
  };

  nextState = pushNotification(nextState, {
    severity: 'success',
    type: 'facility',
    code: 'notif.facilityUnlocked',
    params: { facility: facilityId },
  });

  return { state: nextState, ok: true };
}

export function takeLoan(state: GameState, offerId: string): ActionResult {
  const offer = getLoanOfferById(offerId);
  if (!offer) {
    return { state, ok: false, errorCode: 'error.invalidLoanOffer' };
  }

  if (state.economy.activeLoans.length >= SIM_CONSTANTS.MAX_ACTIVE_LOANS) {
    return {
      state,
      ok: false,
      errorCode: 'error.loanLimitReached',
      errorParams: { max: SIM_CONSTANTS.MAX_ACTIVE_LOANS },
    };
  }

  if (!isLoanOfferEligible(state, offer)) {
    return { state, ok: false, errorCode: 'error.loanNotEligible' };
  }

  const { totalRepayEur, dailyInstallmentEur } = computeLoanTerms(offer);
  const newLoan: ActiveLoan = {
    id: `loan_${state.nextIds.loan}`,
    offerId: offer.id,
    nameKey: offer.nameKey,
    principalEur: offer.principalEur,
    interestRate: offer.interestRate,
    totalRepayEur,
    remainingBalanceEur: totalRepayEur,
    dailyInstallmentEur,
    totalInstallments: offer.termDays,
    remainingInstallments: offer.termDays,
    takenAtDay: state.clock.day,
  };

  let nextState: GameState = {
    ...state,
    economy: {
      ...state.economy,
      balanceEur: roundTo(state.economy.balanceEur + offer.principalEur, 2),
      activeLoans: [...state.economy.activeLoans, newLoan],
    },
    nextIds: {
      ...state.nextIds,
      loan: state.nextIds.loan + 1,
    },
  };

  nextState = pushNotification(nextState, {
    severity: 'info',
    type: 'economy',
    code: 'notif.loanTaken',
    params: {
      principal: Math.round(offer.principalEur),
      installment: roundTo(dailyInstallmentEur, 2),
    },
  });

  return { state: nextState, ok: true };
}

export function repayLoanEarly(state: GameState, loanId: string): ActionResult {
  const loan = state.economy.activeLoans.find((l) => l.id === loanId);
  if (!loan) {
    return { state, ok: false, errorCode: 'error.loanNotFound' };
  }

  const payoffEur = roundTo(loan.remainingBalanceEur, 2);
  if (state.economy.balanceEur < payoffEur) {
    return { state, ok: false, errorCode: 'error.insufficientFunds' };
  }

  let nextState: GameState = {
    ...state,
    economy: {
      ...state.economy,
      balanceEur: roundTo(state.economy.balanceEur - payoffEur, 2),
      activeLoans: state.economy.activeLoans.filter((l) => l.id !== loanId),
      dayAccumulator: {
        ...state.economy.dayAccumulator,
        loanPaymentEur: roundTo(state.economy.dayAccumulator.loanPaymentEur + payoffEur, 2),
      },
      lifetimeExpensesEur: roundTo(state.economy.lifetimeExpensesEur + payoffEur, 2),
    },
  };

  nextState = pushNotification(nextState, {
    severity: 'success',
    type: 'economy',
    code: 'notif.loanPaidOff',
    params: { amount: payoffEur },
  });

  return { state: nextState, ok: true };
}

export const economyEngine: EconomyEngine = {
  accumulateTickElectricity,
  closeDayEconomy,
  closeMonthEconomy,
};
