import { describe, expect, it } from 'vitest';
import { SIM_CONSTANTS, createInitialGameState } from '../index';
import { closeDayEconomy, repayLoanEarly, takeLoan } from '../economy';

describe('Loans (takeLoan, repayLoanEarly, daily installments)', () => {
  it('takes an eligible loan, adds cash, enforces eligibility and active loan limit', () => {
    let state = createInitialGameState({ seed: 400 });
    const startCash = state.economy.balanceEur;

    // Invalid offer
    expect(takeLoan(state, 'loan_nope').errorCode).toBe('error.invalidLoanOffer');

    // Starter loan is eligible immediately
    const res1 = takeLoan(state, 'loan_starter');
    expect(res1.ok).toBe(true);
    state = res1.state;
    expect(state.economy.balanceEur).toBe(startCash + 10000);
    expect(state.economy.activeLoans).toHaveLength(1);
    expect(state.economy.activeLoans[0]).toMatchObject({
      id: 'loan_1',
      offerId: 'loan_starter',
      principalEur: 10000,
      totalRepayEur: 11000,
      remainingBalanceEur: 11000,
      dailyInstallmentEur: 550,
      totalInstallments: 20,
      remainingInstallments: 20,
    });
    expect(state.notifications.some((n) => n.code === 'notif.loanTaken')).toBe(true);
    expect(state.nextIds.loan).toBe(2);

    // Expansion requires reputation >= 28 or first model published (starts at 25)
    expect(takeLoan(state, 'loan_expansion').errorCode).toBe('error.loanNotEligible');

    // Unlock eligibility via reputation and take second loan
    state = { ...state, reputation: 30 };
    const res2 = takeLoan(state, 'loan_expansion');
    expect(res2.ok).toBe(true);
    state = res2.state;
    expect(state.economy.activeLoans).toHaveLength(SIM_CONSTANTS.MAX_ACTIVE_LOANS);

    // Cannot exceed MAX_ACTIVE_LOANS
    const res3 = takeLoan(state, 'loan_starter');
    expect(res3.ok).toBe(false);
    expect(res3.errorCode).toBe('error.loanLimitReached');
  });

  it('deducts daily installments in closeDayEconomy and closes exact balance on final day', () => {
    let state = createInitialGameState({ seed: 401 });
    state = {
      ...state,
      reputation: 50,
      economy: { ...state.economy, balanceEur: 100000 },
    };

    const taken = takeLoan(state, 'loan_scale');
    expect(taken.ok).toBe(true);
    state = taken.state;
    expect(state.economy.balanceEur).toBe(160000);

    // Run 44 daily closes -> 1 installment remaining (1573.48)
    for (let d = 0; d < 44; d++) {
      state = closeDayEconomy(state);
    }
    expect(state.economy.activeLoans).toHaveLength(1);
    expect(state.economy.activeLoans[0].remainingInstallments).toBe(1);
    expect(state.economy.activeLoans[0].remainingBalanceEur).toBe(1573.48);

    // Final day settles the exact remaining balance to 0 and emits payoff notification
    const cashBeforeFinal = state.economy.balanceEur;
    state = closeDayEconomy(state);
    expect(state.economy.activeLoans).toHaveLength(0);
    expect(state.economy.lastDaySummary?.loanPaymentEur).toBe(1573.48);
    expect(state.economy.balanceEur).toBeCloseTo(cashBeforeFinal - 1573.48, 2);
    expect(state.economy.lastDaySummary?.netProfitEur).toBeCloseTo(-1573.48, 2);
    expect(state.notifications.some((n) => n.code === 'notif.loanPaidOff')).toBe(true);
  });

  it('repays a loan early, records loanPaymentEur, and guards missing loan / insufficient funds', () => {
    let state = createInitialGameState({ seed: 402 });
    state = takeLoan(state, 'loan_starter').state;
    const loanId = state.economy.activeLoans[0].id;

    expect(repayLoanEarly(state, 'loan_missing').errorCode).toBe('error.loanNotFound');

    const brokeState = {
      ...state,
      economy: { ...state.economy, balanceEur: 1000 },
    };
    expect(repayLoanEarly(brokeState, loanId).errorCode).toBe('error.insufficientFunds');

    const cashBefore = state.economy.balanceEur;
    const repaid = repayLoanEarly(state, loanId);
    expect(repaid.ok).toBe(true);
    expect(repaid.state.economy.activeLoans).toHaveLength(0);
    expect(repaid.state.economy.balanceEur).toBe(cashBefore - 11000);
    expect(repaid.state.economy.dayAccumulator.loanPaymentEur).toBe(11000);
    expect(repaid.state.notifications.some((n) => n.code === 'notif.loanPaidOff')).toBe(true);

    // Early payoff should appear in daily summary without being double-charged to balanceEur
    const cashAfterRepay = repaid.state.economy.balanceEur;
    const closed = closeDayEconomy(repaid.state);
    expect(closed.economy.lastDaySummary?.loanPaymentEur).toBe(11000);
    expect(closed.economy.lastDaySummary?.netProfitEur).toBe(-11000);
    expect(closed.economy.balanceEur).toBe(cashAfterRepay);
  });
});
