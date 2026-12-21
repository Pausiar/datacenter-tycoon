import {
  AlertTriangle,
  ArrowUpRight,
  Building2,
  TrendingDown,
  TrendingUp,
  Wallet,
  Zap,
} from 'lucide-react';
import { FACILITY_DEFINITIONS, getFacilityDefById } from '@/data';
import {
  formatCurrencyEUR,
  formatNumber,
  formatPue,
  formatSignedCurrencyEUR,
  t,
} from '@/i18n';
import { useGameStore } from '../store/GameStoreContext';
import { tr } from '../utils/i18nHelper';
import { MultiLineChart } from './Charts';
import { ModalShell } from './ModalShell';

export function FinancePanel() {
  const game = useGameStore((s) => s.game);
  const closeModal = useGameStore((s) => s.closeModal);
  const openModal = useGameStore((s) => s.openModal);

  const econ = game.economy;
  const last = econ.lastDaySummary;
  const acc = econ.dayAccumulator;
  const activeFac = game.facilities[game.activeFacilityId];
  const activeFacDef = getFacilityDefById(game.activeFacilityId);

  const dailyRev = last
    ? last.apiRevenueEur + last.contractsRevenueEur + last.hardwareSalesEur
    : acc.apiRevenueEur + acc.contractsRevenueEur + acc.hardwareSalesEur;
  const dailyExp = last
    ? last.electricityCostEur + last.maintenanceCostEur + last.rentCostEur + last.capexEur
    : acc.electricityCostEur + acc.maintenanceCostEur + acc.rentCostEur + acc.capexEur;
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
              {tr('finance.breakdown', 'Desglose (último ciclo)', 'Breakdown (latest cycle)', undefined, game.locale)}
            </h3>
            <dl className="space-y-2 font-mono text-xs">
              <div className="flex justify-between">
                <dt className="font-sans text-dc-muted">{t('finance.apiRevenue', undefined, game.locale)}</dt>
                <dd className="text-dc-money">{formatCurrencyEUR(last?.apiRevenueEur ?? acc.apiRevenueEur, game.locale)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="font-sans text-dc-muted">{t('finance.contractsRevenue', undefined, game.locale)}</dt>
                <dd className="text-dc-money">{formatCurrencyEUR(last?.contractsRevenueEur ?? acc.contractsRevenueEur, game.locale)}</dd>
              </div>
              <div className="flex justify-between border-t border-dc-border/60 pt-2">
                <dt className="font-sans text-dc-muted">{t('finance.electricity', undefined, game.locale)}</dt>
                <dd className="text-dc-energy">{formatCurrencyEUR(last?.electricityCostEur ?? acc.electricityCostEur, game.locale)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="font-sans text-dc-muted">{t('finance.maintenance', undefined, game.locale)}</dt>
                <dd className="text-dc-danger">{formatCurrencyEUR(last?.maintenanceCostEur ?? acc.maintenanceCostEur, game.locale)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="font-sans text-dc-muted">{t('finance.rent', undefined, game.locale)}</dt>
                <dd className="text-dc-danger">
                  {formatCurrencyEUR(monthlyRentTotal, game.locale)}
                  {t('common.perMonth', undefined, game.locale)}
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="font-sans text-dc-muted">{t('finance.capex', undefined, game.locale)}</dt>
                <dd className="text-dc-muted">{formatCurrencyEUR(last?.capexEur ?? acc.capexEur, game.locale)}</dd>
              </div>
            </dl>
          </div>

          <div className="flex flex-col justify-between gap-3 rounded-xl border border-dc-border bg-dc-bg/70 p-4">
            <div>
              <h3 className="mb-3 flex items-center gap-1.5 text-xs font-semibold text-dc-text">
                <Zap className="h-4 w-4 text-dc-energy" />
                <span>{tr('finance.energySummary', 'Eficiencia energética y salas', 'Energy efficiency & rooms', undefined, game.locale)}</span>
              </h3>
              <div className="grid grid-cols-3 gap-2 font-mono text-xs">
                <div className="rounded-lg border border-dc-border/70 bg-dc-surface p-2">
                  <span className="block text-[9px] uppercase text-dc-muted">{t('hud.pue', undefined, game.locale)}</span>
                  <span className="font-semibold text-dc-compute">{formatPue(activeFac.telemetry.pue, game.locale)}</span>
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
                  {formatCurrencyEUR(activeFacDef.monthlyRentEur + activeFacDef.monthlyConnectivityEur, game.locale)}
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
      </div>
    </ModalShell>
  );
}
