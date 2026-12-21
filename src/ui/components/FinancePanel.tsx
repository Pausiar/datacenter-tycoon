import { useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  Building2,
  CheckCircle2,
  Landmark,
  Lock,
  TrendingDown,
  TrendingUp,
  Wallet,
  Zap,
} from 'lucide-react';
import {
  FACILITY_DEFINITIONS,
  LOAN_OFFERS,
  computeLoanTerms,
  getFacilityDefById,
  isLoanOfferEligible,
} from '@/data';
import {
  formatCurrencyEUR,
  formatNumber,
  formatPue,
  formatSignedCurrencyEUR,
  t,
} from '@/i18n';
import { SIM_CONSTANTS } from '@/sim/contracts';
import type { LoanOfferDef } from '@/sim/types';
import { useGameStore } from '../store/GameStoreContext';
import { tr } from '../utils/i18nHelper';
import { MultiLineChart } from './Charts';
import { ModalShell } from './ModalShell';
import { StatBar } from './StatBar';

function getLoanRequirementKey(offer: LoanOfferDef): string {
  if (offer.id === 'loan_expansion') return 'finance.loans.req.expansion';
  if (offer.id === 'loan_scale') return 'finance.loans.req.scale';
  return 'finance.loans.req.none';
}

export function FinancePanel() {
  const game = useGameStore((s) => s.game);
  const closeModal = useGameStore((s) => s.closeModal);
  const openModal = useGameStore((s) => s.openModal);
  const dispatchAction = useGameStore((s) => s.dispatchAction);

  const [confirmPayoffLoanId, setConfirmPayoffLoanId] = useState<string | null>(null);

  const econ = game.economy;
  const last = econ.lastDaySummary;
  const acc = econ.dayAccumulator;
  const activeFac = game.facilities[game.activeFacilityId];
  const activeFacDef = getFacilityDefById(game.activeFacilityId);
  const activeLoans = econ.activeLoans ?? [];
  const maxLoansReached = activeLoans.length >= SIM_CONSTANTS.MAX_ACTIVE_LOANS;

  const dailyRev = last
    ? last.apiRevenueEur + last.contractsRevenueEur + last.hardwareSalesEur
    : acc.apiRevenueEur + acc.contractsRevenueEur + acc.hardwareSalesEur;
  const salaryCost = last?.salaryCostEur ?? acc.salaryCostEur;
  const researchCost = last?.researchCostEur ?? acc.researchCostEur;
  const loanPayment = last?.loanPaymentEur ?? acc.loanPaymentEur;
  const dailyExp = last
    ? last.electricityCostEur +
      last.maintenanceCostEur +
      last.rentCostEur +
      last.salaryCostEur +
      last.researchCostEur +
      last.loanPaymentEur +
      last.capexEur
    : acc.electricityCostEur +
      acc.maintenanceCostEur +
      acc.rentCostEur +
      acc.salaryCostEur +
      acc.researchCostEur +
      acc.loanPaymentEur +
      acc.capexEur;
  const netProfit = last ? last.netProfitEur : dailyRev - dailyExp;

  const monthlyRentTotal = FACILITY_DEFINITIONS.reduce((sum, def) => {
    const inst = game.facilities[def.id];
    if (!inst.unlocked) return sum;
    return sum + def.monthlyRentEur + def.monthlyConnectivityEur;
  }, 0);

  const history = econ.financeHistory;
  const chartLabels = history.map((h) => `D${h.day}`);
  const chartSeries = [
    {
      id: 'cash',
      label: t('finance.balance', undefined, game.locale),
      color: '#22C55E',
      values: history.map((h) => h.cashEndEur),
      strokeWidth: 2.2,
    },
    {
      id: 'netProfit',
      label: t('finance.netProfit', undefined, game.locale),
      color: '#06B6D4',
      values: history.map((h) => h.netProfitEur),
      strokeWidth: 2,
    },
    {
      id: 'electricity',
      label: t('finance.electricity', undefined, game.locale),
      color: '#F59E0B',
      values: history.map((h) => h.electricityCostEur),
      strokeWidth: 1.5,
      dashed: true,
    },
  ];

  return (
    <ModalShell
      title={t('finance.title', undefined, game.locale)}
      subtitle={`${t('finance.balance', undefined, game.locale)}: ${formatCurrencyEUR(econ.balanceEur, game.locale)}`}
      icon={<Wallet className="h-4 w-4 text-dc-money" />}
      size="xl"
      onClose={closeModal}
    >
      <div className="space-y-4">
        {game.flags.liquidityCrisisActive && (
          <div className="flex items-center gap-2 rounded-xl border border-dc-danger/60 bg-dc-danger/15 px-4 py-3 text-xs font-medium text-dc-danger">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>{t('finance.crisisWarning', undefined, game.locale)}</span>
          </div>
        )}

        {/* Top KPIs */}
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <div className="rounded-xl border border-dc-border bg-dc-bg/70 p-3.5">
            <span className="text-[10px] uppercase text-dc-muted">
              {t('finance.balance', undefined, game.locale)}
            </span>
            <div
              className={`mt-1 font-mono text-lg font-bold tabular-nums ${
                econ.balanceEur >= 0 ? 'text-dc-money' : 'text-dc-danger'
              }`}
            >
              {formatCurrencyEUR(econ.balanceEur, game.locale)}
            </div>
          </div>

          <div className="rounded-xl border border-dc-border bg-dc-bg/70 p-3.5">
            <span className="flex items-center gap-1 text-[10px] uppercase text-dc-muted">
              <TrendingUp className="h-3 w-3 text-dc-money" />
              {t('finance.dailyRevenue', undefined, game.locale)}
            </span>
            <div className="mt-1 font-mono text-lg font-bold tabular-nums text-dc-money">
              {formatCurrencyEUR(dailyRev, game.locale)}
            </div>
          </div>

          <div className="rounded-xl border border-dc-border bg-dc-bg/70 p-3.5">
            <span className="flex items-center gap-1 text-[10px] uppercase text-dc-muted">
              <TrendingDown className="h-3 w-3 text-dc-danger" />
              {t('finance.dailyExpenses', undefined, game.locale)}
            </span>
            <div className="mt-1 font-mono text-lg font-bold tabular-nums text-dc-danger">
              {formatCurrencyEUR(dailyExp, game.locale)}
            </div>
            {loanPayment > 0 && (
              <span className="mt-0.5 block font-mono text-[10px] text-dc-energy">
                {t('finance.loanPayment', undefined, game.locale)}:{' '}
                {formatCurrencyEUR(loanPayment, game.locale)}
              </span>
            )}
          </div>

          <div className="rounded-xl border border-dc-border bg-dc-bg/70 p-3.5">
            <span className="text-[10px] uppercase text-dc-muted">
              {t('finance.netProfit', undefined, game.locale)}
            </span>
            <div
              className={`mt-1 font-mono text-lg font-bold tabular-nums ${
                netProfit >= 0 ? 'text-dc-money' : 'text-dc-danger'
              }`}
            >
              {formatSignedCurrencyEUR(netProfit, game.locale)}
            </div>
          </div>
        </div>

        {/* Chart */}
        <div className="rounded-xl border border-dc-border bg-dc-bg/70 p-4">
          <h3 className="mb-3 text-xs font-semibold text-dc-text">
            {t('finance.historyChart', undefined, game.locale)}
          </h3>
          <MultiLineChart
            series={chartSeries}
            labels={chartLabels}
            formatY={(v) => `${Math.round(v / 1000)}k`}
            emptyText={tr(
              'finance.noHistoryYet',
              'Los datos financieros aparecerán al cierre del Día 1.',
              'Financial history will appear after Day 1 closes.',
              undefined,
              game.locale,
            )}
          />
        </div>

        {/* Breakdown + Energy & Facilities */}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <div className="rounded-xl border border-dc-border bg-dc-bg/70 p-4">
            <h3 className="mb-3 text-xs font-semibold text-dc-text">
              {tr(
                'finance.breakdown',
                'Desglose (último ciclo)',
                'Breakdown (latest cycle)',
                undefined,
                game.locale,
              )}
            </h3>
            <dl className="space-y-2 font-mono text-xs">
              <div className="flex justify-between">
                <dt className="font-sans text-dc-muted">
                  {t('finance.apiRevenue', undefined, game.locale)}
                </dt>
                <dd className="text-dc-money">
                  {formatCurrencyEUR(last?.apiRevenueEur ?? acc.apiRevenueEur, game.locale)}
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="font-sans text-dc-muted">
                  {t('finance.contractsRevenue', undefined, game.locale)}
                </dt>
                <dd className="text-dc-money">
                  {formatCurrencyEUR(
                    last?.contractsRevenueEur ?? acc.contractsRevenueEur,
                    game.locale,
                  )}
                </dd>
              </div>
              <div className="flex justify-between border-t border-dc-border/60 pt-2">
                <dt className="font-sans text-dc-muted">
                  {t('finance.electricity', undefined, game.locale)}
                </dt>
                <dd className="text-dc-energy">
                  {formatCurrencyEUR(
                    last?.electricityCostEur ?? acc.electricityCostEur,
                    game.locale,
                  )}
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="font-sans text-dc-muted">
                  {t('finance.maintenance', undefined, game.locale)}
                </dt>
                <dd className="text-dc-danger">
                  {formatCurrencyEUR(
                    last?.maintenanceCostEur ?? acc.maintenanceCostEur,
                    game.locale,
                  )}
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="font-sans text-dc-muted">
                  {t('finance.salaries', undefined, game.locale)}
                </dt>
                <dd className="text-dc-danger">{formatCurrencyEUR(salaryCost, game.locale)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="font-sans text-dc-muted">
                  {t('finance.research', undefined, game.locale)}
                </dt>
                <dd className="text-dc-danger">{formatCurrencyEUR(researchCost, game.locale)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="font-sans text-dc-muted">
                  {t('finance.loanPayment', undefined, game.locale)}
                </dt>
                <dd className={loanPayment > 0 ? 'text-dc-energy' : 'text-dc-muted'}>
                  {formatCurrencyEUR(loanPayment, game.locale)}
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="font-sans text-dc-muted">
                  {t('finance.rent', undefined, game.locale)}
                </dt>
                <dd className="text-dc-danger">
                  {formatCurrencyEUR(monthlyRentTotal, game.locale)}
                  {t('common.perMonth', undefined, game.locale)}
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="font-sans text-dc-muted">
                  {t('finance.capex', undefined, game.locale)}
                </dt>
                <dd className="text-dc-muted">
                  {formatCurrencyEUR(last?.capexEur ?? acc.capexEur, game.locale)}
                </dd>
              </div>
            </dl>
          </div>

          <div className="flex flex-col justify-between gap-3 rounded-xl border border-dc-border bg-dc-bg/70 p-4">
            <div>
              <h3 className="mb-3 flex items-center gap-1.5 text-xs font-semibold text-dc-text">
                <Zap className="h-4 w-4 text-dc-energy" />
                <span>
                  {tr(
                    'finance.energySummary',
                    'Eficiencia energética y salas',
                    'Energy efficiency & rooms',
                    undefined,
                    game.locale,
                  )}
                </span>
              </h3>
              <div className="grid grid-cols-3 gap-2 font-mono text-xs">
                <div className="rounded-lg border border-dc-border/70 bg-dc-surface p-2">
                  <span className="block text-[9px] uppercase text-dc-muted">
                    {t('hud.pue', undefined, game.locale)}
                  </span>
                  <span className="font-semibold text-dc-compute">
                    {formatPue(activeFac.telemetry.pue, game.locale)}
                  </span>
                </div>
                <div className="rounded-lg border border-dc-border/70 bg-dc-surface p-2">
                  <span className="block text-[9px] uppercase text-dc-muted">€/kWh</span>
                  <span className="font-semibold text-dc-energy">
                    {formatCurrencyEUR(econ.electricityRateEurPerKwh, game.locale, {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                    })}
                  </span>
                </div>
                <div className="rounded-lg border border-dc-border/70 bg-dc-surface p-2">
                  <span className="block text-[9px] uppercase text-dc-muted">kWh</span>
                  <span className="font-semibold text-dc-text">
                    {formatNumber(last?.kwhConsumed ?? acc.kwhConsumed, game.locale, 1)}
                  </span>
                </div>
              </div>
              <div className="mt-3 flex items-center justify-between rounded-lg border border-dc-border/70 bg-dc-surface px-3 py-2 text-xs">
                <span className="flex items-center gap-2 text-dc-text">
                  <Building2 className="h-3.5 w-3.5 text-dc-compute" />
                  {t(activeFacDef.nameKey, undefined, game.locale)}
                </span>
                <span className="font-mono text-dc-muted">
                  {formatCurrencyEUR(
                    activeFacDef.monthlyRentEur + activeFacDef.monthlyConnectivityEur,
                    game.locale,
                  )}
                  {t('common.perMonth', undefined, game.locale)}
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => openModal('facilities')}
              className="flex w-full items-center justify-center gap-1 rounded-lg border border-dc-compute/50 bg-dc-compute/15 px-3 py-2 text-xs font-semibold text-dc-compute transition hover:bg-dc-compute/25"
            >
              <span>{t('facilities.title', undefined, game.locale)}</span>
              <ArrowUpRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Loans section */}
        <div className="space-y-4 rounded-xl border border-dc-border bg-dc-bg/70 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="flex items-center gap-2 text-sm font-semibold text-dc-text">
              <Landmark className="h-4 w-4 text-dc-compute" />
              <span>{t('finance.loans.title', undefined, game.locale)}</span>
            </h3>
            <span className="rounded bg-dc-surface px-2 py-0.5 font-mono text-[11px] text-dc-muted">
              {t(
                'finance.loans.activeTitle',
                { count: activeLoans.length, max: SIM_CONSTANTS.MAX_ACTIVE_LOANS },
                game.locale,
              )}
            </span>
          </div>

          {/* Active loans */}
          {activeLoans.length === 0 ? (
            <div className="rounded-lg border border-dashed border-dc-border bg-dc-surface/40 px-4 py-3 text-xs text-dc-muted">
              {t('finance.loans.noActive', undefined, game.locale)}
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {activeLoans.map((loan) => {
                const paidInstallments = Math.max(
                  0,
                  loan.totalInstallments - loan.remainingInstallments,
                );
                const progressPct =
                  loan.totalInstallments > 0
                    ? (paidInstallments / loan.totalInstallments) * 100
                    : 0;
                const canPayoff = econ.balanceEur >= loan.remainingBalanceEur;
                const confirming = confirmPayoffLoanId === loan.id;

                return (
                  <div
                    key={loan.id}
                    className="space-y-2.5 rounded-xl border border-dc-energy/40 bg-dc-surface p-3.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h4 className="text-xs font-semibold text-dc-text">
                          {t(loan.nameKey, undefined, game.locale)}
                        </h4>
                        <span className="font-mono text-[10px] text-dc-muted">
                          {t('finance.loans.principal', undefined, game.locale)}:{' '}
                          {formatCurrencyEUR(loan.principalEur, game.locale)} ·{' '}
                          {Math.round(loan.interestRate * 100)}% ·{' '}
                          {t('common.day', { day: loan.takenAtDay }, game.locale)}
                        </span>
                      </div>
                      <span className="rounded bg-dc-energy/15 px-2 py-0.5 font-mono text-[10px] font-medium text-dc-energy">
                        {loan.remainingInstallments} d
                      </span>
                    </div>

                    <div className="grid grid-cols-2 gap-2 font-mono text-xs">
                      <div className="rounded-lg border border-dc-border/60 bg-dc-bg/60 p-2">
                        <span className="block font-sans text-[9px] uppercase text-dc-muted">
                          {t('finance.loans.remainingBalance', undefined, game.locale)}
                        </span>
                        <span className="font-semibold text-dc-danger">
                          {formatCurrencyEUR(loan.remainingBalanceEur, game.locale)}
                        </span>
                      </div>
                      <div className="rounded-lg border border-dc-border/60 bg-dc-bg/60 p-2">
                        <span className="block font-sans text-[9px] uppercase text-dc-muted">
                          {t('finance.loans.dailyInstallment', undefined, game.locale)}
                        </span>
                        <span className="font-semibold text-dc-energy">
                          {formatCurrencyEUR(loan.dailyInstallmentEur, game.locale)}
                          {t('common.perDay', undefined, game.locale)}
                        </span>
                      </div>
                    </div>

                    <StatBar
                      label={t(
                        'finance.loans.installmentsProgress',
                        { paid: paidInstallments, total: loan.totalInstallments },
                        game.locale,
                      )}
                      valueText={`${Math.round(progressPct)}%`}
                      percent={progressPct}
                      colorClass="bg-dc-money"
                      heightClass="h-1.5"
                    />

                    <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                      {!confirming ? (
                        <button
                          type="button"
                          disabled={!canPayoff}
                          onClick={() => setConfirmPayoffLoanId(loan.id)}
                          className="rounded-lg border border-dc-money/50 bg-dc-money/15 px-3 py-1.5 text-[11px] font-semibold text-dc-money transition hover:bg-dc-money/25 disabled:cursor-not-allowed disabled:opacity-40"
                        >
                          {t('finance.loans.repayEarly', undefined, game.locale)} (
                          {formatCurrencyEUR(loan.remainingBalanceEur, game.locale)})
                        </button>
                      ) : (
                        <>
                          <span className="text-[11px] text-dc-energy">
                            {t(
                              'finance.loans.repayEarlyConfirm',
                              { amount: formatCurrencyEUR(loan.remainingBalanceEur, game.locale) },
                              game.locale,
                            )}
                          </span>
                          <button
                            type="button"
                            onClick={() => setConfirmPayoffLoanId(null)}
                            className="rounded-lg border border-dc-border bg-dc-bg px-2.5 py-1 text-[11px] text-dc-muted hover:text-dc-text"
                          >
                            {t('common.cancel', undefined, game.locale)}
                          </button>
                          <button
                            type="button"
                            disabled={!canPayoff}
                            onClick={() => {
                              const ok = dispatchAction({
                                type: 'REPAY_LOAN_EARLY',
                                loanId: loan.id,
                              });
                              if (ok) {
                                setConfirmPayoffLoanId(null);
                              }
                            }}
                            className="rounded-lg bg-dc-money px-3 py-1 text-[11px] font-semibold text-dc-bg hover:brightness-110 disabled:opacity-40"
                          >
                            {t('common.confirm', undefined, game.locale)}
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Available Loan Offers */}
          <div className="space-y-2.5 pt-1">
            <h4 className="text-xs font-semibold text-dc-text">
              {t('finance.loans.offersTitle', undefined, game.locale)}
            </h4>
            {maxLoansReached && (
              <div className="flex items-center gap-2 rounded-lg border border-dc-energy/40 bg-dc-energy/10 px-3 py-2 text-[11px] text-dc-energy">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                <span>
                  {t(
                    'finance.loans.maxReached',
                    { max: SIM_CONSTANTS.MAX_ACTIVE_LOANS },
                    game.locale,
                  )}
                </span>
              </div>
            )}
            <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
              {LOAN_OFFERS.map((offer) => {
                const { totalRepayEur, dailyInstallmentEur } = computeLoanTerms(offer);
                const eligible = isLoanOfferEligible(game, offer);
                const disabled = !eligible || maxLoansReached;

                return (
                  <div
                    key={offer.id}
                    className={`flex flex-col justify-between gap-3 rounded-xl border p-3.5 ${
                      eligible
                        ? 'border-dc-border bg-dc-surface'
                        : 'border-dc-border/60 bg-dc-surface/50 opacity-75'
                    }`}
                  >
                    <div className="space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <h5 className="text-xs font-semibold text-dc-text">
                          {t(offer.nameKey, undefined, game.locale)}
                        </h5>
                        {eligible ? (
                          <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-dc-money" />
                        ) : (
                          <Lock className="h-3.5 w-3.5 shrink-0 text-dc-muted" />
                        )}
                      </div>
                      <p className="text-[11px] leading-snug text-dc-muted">
                        {t(offer.descriptionKey, undefined, game.locale)}
                      </p>

                      <dl className="space-y-1 border-t border-dc-border/60 pt-2 font-mono text-[11px]">
                        <div className="flex justify-between">
                          <dt className="font-sans text-dc-muted">
                            {t('finance.loans.principal', undefined, game.locale)}
                          </dt>
                          <dd className="font-semibold text-dc-money">
                            +{formatCurrencyEUR(offer.principalEur, game.locale)}
                          </dd>
                        </div>
                        <div className="flex justify-between">
                          <dt className="font-sans text-dc-muted">
                            {t('finance.loans.interest', undefined, game.locale)}
                          </dt>
                          <dd className="text-dc-text">{Math.round(offer.interestRate * 100)}%</dd>
                        </div>
                        <div className="flex justify-between">
                          <dt className="font-sans text-dc-muted">
                            {t('finance.loans.termDays', undefined, game.locale)}
                          </dt>
                          <dd className="text-dc-text">{offer.termDays} d</dd>
                        </div>
                        <div className="flex justify-between">
                          <dt className="font-sans text-dc-muted">
                            {t('finance.loans.dailyInstallment', undefined, game.locale)}
                          </dt>
                          <dd className="text-dc-energy">
                            {formatCurrencyEUR(dailyInstallmentEur, game.locale, {
                              minimumFractionDigits: 2,
                              maximumFractionDigits: 2,
                            })}
                            {t('common.perDay', undefined, game.locale)}
                          </dd>
                        </div>
                        <div className="flex justify-between">
                          <dt className="font-sans text-dc-muted">
                            {t('finance.loans.totalRepay', undefined, game.locale)}
                          </dt>
                          <dd className="text-dc-text">
                            {formatCurrencyEUR(totalRepayEur, game.locale)}
                          </dd>
                        </div>
                      </dl>
                    </div>

                    <div className="space-y-2">
                      <div
                        className={`text-[10px] ${
                          eligible ? 'text-dc-muted' : 'font-medium text-dc-energy'
                        }`}
                      >
                        {eligible
                          ? t(getLoanRequirementKey(offer), undefined, game.locale)
                          : `${t('finance.loans.locked', undefined, game.locale)}: ${t(
                              getLoanRequirementKey(offer),
                              undefined,
                              game.locale,
                            )}`}
                      </div>
                      <button
                        type="button"
                        disabled={disabled}
                        onClick={() =>
                          dispatchAction({
                            type: 'TAKE_LOAN',
                            offerId: offer.id,
                          })
                        }
                        className="w-full rounded-lg bg-dc-compute px-3 py-1.5 text-xs font-semibold text-dc-bg transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        {t('finance.loans.takeLoan', undefined, game.locale)}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </ModalShell>
  );
}
