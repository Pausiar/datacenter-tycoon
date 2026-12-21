import { useState, useRef, useEffect } from 'react';
import {
  AlertTriangle,
  Bell,
  Clock,
  Cpu,
  FastForward,
  FlaskConical,
  HelpCircle,
  Pause,
  Play,
  Settings,
  Thermometer,
  TrendingDown,
  TrendingUp,
  Wallet,
  Zap,
  CheckCheck,
  Trash2,
} from 'lucide-react';
import {
  formatCurrencyEUR,
  formatGameDate,
  formatPowerKw,
  formatSignedCurrencyEUR,
  formatTempC,
  t,
} from '@/i18n';
import { useGameStore } from '../store/GameStoreContext';
import type { GameSpeed } from '../store/useGameStore';
import { trNotif } from '../utils/i18nHelper';

const SPEED_OPTIONS: Array<{ speed: GameSpeed; labelKey: string }> = [
  { speed: 0, labelKey: 'hud.speed.pause' },
  { speed: 1, labelKey: 'hud.speed.1x' },
  { speed: 2, labelKey: 'hud.speed.2x' },
  { speed: 4, labelKey: 'hud.speed.4x' },
];

export function TopBar() {
  const game = useGameStore((s) => s.game);
  const speed = useGameStore((s) => s.speed);
  const setSpeed = useGameStore((s) => s.setSpeed);
  const openModal = useGameStore((s) => s.openModal);
  const openEventModal = useGameStore((s) => s.openEventModal);
  const openTutorial = useGameStore((s) => s.openTutorial);
  const dispatchAction = useGameStore((s) => s.dispatchAction);
  const [notifOpen, setNotifOpen] = useState(false);
  const popoverRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!notifOpen) return;
    const onDocClick = (e: MouseEvent) => {
      if (popoverRef.current && !popoverRef.current.contains(e.target as Node)) {
        setNotifOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [notifOpen]);

  const facility = game.facilities[game.activeFacilityId];
  const tel = facility.telemetry;
  const powerPct = facility.maxPowerKw > 0 ? (tel.totalPowerKw / facility.maxPowerKw) * 100 : 0;
  const unreadCount = game.notifications.filter((n) => !n.read).length;

  const acc = game.economy.dayAccumulator;
  const liveIncome = acc.apiRevenueEur + acc.contractsRevenueEur + acc.hardwareSalesEur;
  const liveExpense =
    acc.electricityCostEur +
    acc.maintenanceCostEur +
    acc.rentCostEur +
    (acc.salaryCostEur ?? 0) +
    (acc.researchCostEur ?? 0) +
    acc.capexEur;
  const lastSummary = game.economy.lastDaySummary;
  const dailyIncome =
    liveIncome > 0 || !lastSummary
      ? liveIncome
      : lastSummary.apiRevenueEur + lastSummary.contractsRevenueEur;
  const dailyExpense =
    liveExpense > 0 || !lastSummary
      ? liveExpense
      : lastSummary.electricityCostEur +
        lastSummary.maintenanceCostEur +
        lastSummary.rentCostEur +
        (lastSummary.salaryCostEur ?? 0) +
        (lastSummary.researchCostEur ?? 0);
  const dailyProfit = lastSummary ? lastSummary.netProfitEur : dailyIncome - dailyExpense;

  const activeEvents = game.events.activeEvents.filter((e) => !e.resolved);
  const hasDangerEvent = activeEvents.some((e) => e.severity === 'danger');
  const activeResearch = game.research.activeProjects[0] ?? null;
  const activeResearchPct = activeResearch
    ? Math.min(100, Math.round((activeResearch.progressDays / Math.max(1, activeResearch.durationDays)) * 100))
    : 0;

  const tempTone =
    tel.temperatureC > 38
      ? 'text-dc-danger border-dc-danger/50 bg-dc-danger/10'
      : tel.temperatureC > 28
        ? 'text-dc-energy border-dc-energy/50 bg-dc-energy/10'
        : 'text-dc-compute border-dc-border bg-dc-bg/70';

  const powerBarColor = tel.powerOverloaded
    ? 'bg-dc-danger'
    : powerPct > 85
      ? 'bg-dc-energy'
      : 'bg-dc-money';

  return (
    <header className="relative z-30 flex h-14 shrink-0 items-center justify-between gap-2 border-b border-dc-border bg-dc-surface/95 px-3 backdrop-blur-md">
      {/* Brand + Company */}
      <div className="flex min-w-0 items-center gap-2.5">
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-dc-compute/50 bg-gradient-to-br from-dc-compute/25 to-dc-ai/25 text-dc-compute shadow-inner">
          <Cpu className="h-4 w-4" />
        </div>
        <div className="hidden min-w-0 md:block">
          <div className="truncate text-xs font-bold tracking-[0.14em] text-dc-text">
            {t('app.title')}
          </div>
          <div className="truncate text-[10px] font-mono text-dc-muted">
            {game.companyName}
          </div>
        </div>
      </div>

      {/* Center: Speed + Clock + Cash + Delta */}
      <div className="flex items-center gap-2 overflow-x-auto py-1">
        {/* Speed Controls */}
        <div className="flex shrink-0 items-center gap-0.5 rounded-lg border border-dc-border bg-dc-bg/80 p-0.5">
          {SPEED_OPTIONS.map((opt) => {
            const active = speed === opt.speed;
            return (
              <button
                key={opt.speed}
                type="button"
                onClick={() => setSpeed(opt.speed)}
                title={t(opt.labelKey)}
                aria-label={t(opt.labelKey)}
                className={`flex h-7 min-w-[28px] items-center justify-center gap-0.5 rounded px-1.5 font-mono text-[11px] font-semibold transition ${
                  active
                    ? opt.speed === 0
                      ? 'bg-dc-energy/25 text-dc-energy ring-1 ring-dc-energy/50'
                      : 'bg-dc-compute/25 text-dc-compute ring-1 ring-dc-compute/50'
                    : 'text-dc-muted hover:bg-dc-active hover:text-dc-text'
                }`}
              >
                {opt.speed === 0 && <Pause className="h-3.5 w-3.5" />}
                {opt.speed === 1 && <Play className="h-3.5 w-3.5" />}
                {opt.speed === 2 && (
                  <>
                    <FastForward className="h-3 w-3" />
                    <span>2×</span>
                  </>
                )}
                {opt.speed === 4 && (
                  <>
                    <FastForward className="h-3 w-3" />
                    <span>4×</span>
                  </>
                )}
              </button>
            );
          })}
        </div>

        {/* Date / Clock */}
        <div className="flex shrink-0 items-center gap-1.5 rounded-lg border border-dc-border bg-dc-bg/70 px-2.5 py-1 text-xs font-mono tabular-nums text-dc-text">
          <Clock className="h-3.5 w-3.5 text-dc-compute" />
          <span>{formatGameDate(game.clock, game.locale)}</span>
        </div>

        {/* Cash */}
        <button
          type="button"
          onClick={() => openModal('finance')}
          className={`flex shrink-0 items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-mono font-semibold tabular-nums transition hover:bg-dc-active ${
            game.economy.balanceEur < 0
              ? 'border-dc-danger/60 bg-dc-danger/10 text-dc-danger'
              : 'border-dc-money/40 bg-dc-money/10 text-dc-money'
          }`}
          title={t('hud.balance')}
        >
          <Wallet className="h-3.5 w-3.5" />
          <span>{formatCurrencyEUR(game.economy.balanceEur, game.locale)}</span>
        </button>

        {/* Daily Income / Expense / Profit */}
        <button
          type="button"
          onClick={() => openModal('finance')}
          className="hidden shrink-0 items-center gap-2 rounded-lg border border-dc-border bg-dc-bg/70 px-2.5 py-1 text-[11px] font-mono tabular-nums transition hover:bg-dc-active xl:flex"
          title={t('hud.dailyFlow')}
        >
          <span className="flex items-center gap-0.5 text-dc-money">
            <TrendingUp className="h-3 w-3" />
            {formatSignedCurrencyEUR(dailyIncome, game.locale)}
          </span>
          <span className="text-dc-border">|</span>
          <span className="flex items-center gap-0.5 text-dc-danger">
            <TrendingDown className="h-3 w-3" />
            {formatSignedCurrencyEUR(-Math.abs(dailyExpense), game.locale)}
          </span>
          <span className="text-dc-border">|</span>
          <span className={dailyProfit >= 0 ? 'font-semibold text-dc-money' : 'font-semibold text-dc-danger'}>
            {formatSignedCurrencyEUR(dailyProfit, game.locale)}
            {t('common.perDay')}
          </span>
        </button>

        {/* Power bar */}
        <button
          type="button"
          onClick={() => openModal('facilities')}
          className={`hidden shrink-0 items-center gap-2 rounded-lg border px-2.5 py-1 transition hover:bg-dc-active lg:flex ${
            tel.powerOverloaded
              ? 'border-dc-danger/60 bg-dc-danger/10'
              : 'border-dc-border bg-dc-bg/70'
          }`}
          title={t('hud.power')}
        >
          <Zap className={`h-3.5 w-3.5 ${tel.powerOverloaded ? 'text-dc-danger' : 'text-dc-energy'}`} />
          <div className="flex flex-col gap-0.5">
            <span className="font-mono text-[10px] leading-none tabular-nums text-dc-text">
              {formatPowerKw(tel.totalPowerKw, game.locale)} / {formatPowerKw(facility.maxPowerKw, game.locale)}
            </span>
            <div className="h-1 w-20 overflow-hidden rounded-full bg-dc-active">
              <div
                className={`h-full rounded-full transition-all ${powerBarColor}`}
                style={{ width: `${Math.min(100, Math.max(0, powerPct))}%` }}
              />
            </div>
          </div>
        </button>

        {/* Temp badge */}
        <button
          type="button"
          onClick={() => openModal('facilities')}
          className={`hidden shrink-0 items-center gap-1 rounded-lg border px-2 py-1 text-xs font-mono tabular-nums transition hover:brightness-110 sm:flex ${tempTone}`}
          title={t('hud.temperature')}
        >
          <Thermometer className="h-3.5 w-3.5" />
          <span>{formatTempC(tel.temperatureC, game.locale)}</span>
        </button>

        {/* Active R&D micro-pill */}
        {activeResearch && (
          <button
            type="button"
            onClick={() => openModal('research')}
            className="hidden shrink-0 items-center gap-1.5 rounded-lg border border-dc-ai/50 bg-dc-ai/15 px-2 py-1 text-[11px] font-mono tabular-nums text-dc-ai transition hover:bg-dc-ai/25 md:flex"
            title={t('hud.rpRate', { rate: game.research.dailyRpRate.toFixed(1) }, game.locale)}
          >
            <FlaskConical className="h-3.5 w-3.5" />
            <span>{t('hud.researching', undefined, game.locale)} {activeResearchPct}%</span>
          </button>
        )}

        {/* Active Events Alert Pill */}
        {activeEvents.length > 0 && (
          <button
            type="button"
            onClick={() => openEventModal(activeEvents[0].id)}
            className={`flex shrink-0 items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition hover:brightness-110 ${
              hasDangerEvent
                ? 'animate-pulse border-dc-danger/70 bg-dc-danger/20 text-dc-danger'
                : 'border-dc-energy/60 bg-dc-energy/15 text-dc-energy'
            }`}
            title={t('hud.activeEvent', undefined, game.locale)}
          >
            <AlertTriangle className="h-3.5 w-3.5" />
            <span className="whitespace-nowrap">
              {activeEvents.length === 1
                ? t('hud.activeEvent', undefined, game.locale)
                : t('hud.activeEvents', { count: activeEvents.length }, game.locale)}
            </span>
          </button>
        )}
      </div>

      {/* Right actions: Notifications + Settings */}
      <div className="flex shrink-0 items-center gap-1.5">
        <div className="relative" ref={popoverRef}>
          <button
            type="button"
            onClick={() => setNotifOpen((v) => !v)}
            className="relative flex h-8 w-8 items-center justify-center rounded-lg border border-dc-border bg-dc-bg/70 text-dc-muted transition hover:bg-dc-active hover:text-dc-text"
            aria-label={t('hud.notifications')}
            title={t('hud.notifications')}
          >
            <Bell className="h-4 w-4" />
            {unreadCount > 0 && (
              <span className="absolute -right-1 -top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-dc-danger px-1 font-mono text-[9px] font-bold text-white">
                {unreadCount > 99 ? '99+' : unreadCount}
              </span>
            )}
          </button>

          {notifOpen && (
            <div className="fixed right-3 top-14 z-50 w-80 max-w-[92vw] overflow-hidden rounded-xl border border-dc-border bg-dc-surface/95 shadow-2xl shadow-black/60 backdrop-blur-md">
              <div className="flex items-center justify-between border-b border-dc-border bg-dc-bg/70 px-3 py-2">
                <span className="text-xs font-semibold text-dc-text">
                  {t('hud.notifications')}
                </span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => dispatchAction({ type: 'MARK_ALL_NOTIFICATIONS_READ' })}
                    className="flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] text-dc-muted transition hover:bg-dc-active hover:text-dc-text"
                    title={t('hud.markAllRead')}
                  >
                    <CheckCheck className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => dispatchAction({ type: 'CLEAR_NOTIFICATIONS' })}
                    className="flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] text-dc-muted transition hover:bg-dc-active hover:text-dc-danger"
                    title={t('hud.clearAll')}
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              </div>
              <div className="max-h-72 overflow-y-auto divide-y divide-dc-border/60">
                {game.notifications.length === 0 ? (
                  <p className="p-4 text-center text-xs text-dc-muted">
                    {t('hud.noNotifications')}
                  </p>
                ) : (
                  [...game.notifications]
                    .reverse()
                    .slice(0, 20)
                    .map((n) => {
                      const dotColor =
                        n.severity === 'danger'
                          ? 'bg-dc-danger'
                          : n.severity === 'warning'
                            ? 'bg-dc-energy'
                            : n.severity === 'success'
                              ? 'bg-dc-money'
                              : 'bg-dc-compute';
                      return (
                        <button
                          key={n.id}
                          type="button"
                          onClick={() =>
                            dispatchAction({
                              type: 'MARK_NOTIFICATION_READ',
                              notificationId: n.id,
                            })
                          }
                          className={`flex w-full items-start gap-2.5 px-3 py-2.5 text-left transition hover:bg-dc-active/70 ${
                            n.read ? 'opacity-65' : 'bg-dc-active/25'
                          }`}
                        >
                          <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${dotColor}`} />
                          <div className="min-w-0 flex-1">
                            <p className="text-xs leading-snug text-dc-text">
                              {trNotif(n.code, n.params, game.locale)}
                            </p>
                            <span className="mt-0.5 block font-mono text-[10px] text-dc-muted">
                              {t('common.day', { day: n.day })}
                            </span>
                          </div>
                        </button>
                      );
                    })
                )}
              </div>
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={openTutorial}
          className="flex h-8 w-8 items-center justify-center rounded-lg border border-dc-border bg-dc-bg/70 text-dc-muted transition hover:border-dc-compute/50 hover:bg-dc-active hover:text-dc-compute"
          aria-label={t('hud.help', undefined, game.locale)}
          title={t('hud.help', undefined, game.locale)}
        >
          <HelpCircle className="h-4 w-4" />
        </button>

        <button
          type="button"
          onClick={() => openModal('settings')}
          className="flex h-8 w-8 items-center justify-center rounded-lg border border-dc-border bg-dc-bg/70 text-dc-muted transition hover:bg-dc-active hover:text-dc-text"
          aria-label={t('hud.settings')}
          title={t('hud.settings')}
        >
          <Settings className="h-4 w-4" />
        </button>
      </div>
    </header>
  );
}
