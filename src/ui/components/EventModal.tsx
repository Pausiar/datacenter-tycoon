import {
  AlertTriangle,
  Building2,
  Clock,
  Info,
  Lock,
  ShieldAlert,
  Sparkles,
  X,
} from 'lucide-react';
import { getFacilityDefById, getResearchNodeById } from '@/data';
import { formatCurrencyEUR, formatDurationFromTicks, t } from '@/i18n';
import type { ActiveGameEvent, EventSeverity } from '@/sim/types';
import { useGameStore } from '../store/GameStoreContext';

export interface EventModalProps {
  event: ActiveGameEvent;
  onDismiss: () => void;
}

const SEVERITY_STYLE: Record<
  EventSeverity,
  {
    border: string;
    bg: string;
    text: string;
    badge: string;
    icon: typeof AlertTriangle;
  }
> = {
  info: {
    border: 'border-dc-compute/60',
    bg: 'bg-dc-compute/10',
    text: 'text-dc-compute',
    badge: 'bg-dc-compute/20 text-dc-compute',
    icon: Info,
  },
  warning: {
    border: 'border-dc-energy/60',
    bg: 'bg-dc-energy/10',
    text: 'text-dc-energy',
    badge: 'bg-dc-energy/20 text-dc-energy',
    icon: AlertTriangle,
  },
  danger: {
    border: 'border-dc-danger/70',
    bg: 'bg-dc-danger/10',
    text: 'text-dc-danger',
    badge: 'bg-dc-danger/25 text-dc-danger',
    icon: ShieldAlert,
  },
  opportunity: {
    border: 'border-dc-money/60',
    bg: 'bg-dc-money/10',
    text: 'text-dc-money',
    badge: 'bg-dc-money/20 text-dc-money',
    icon: Sparkles,
  },
};

export function EventModal({ event, onDismiss }: EventModalProps) {
  const game = useGameStore((s) => s.game);
  const dispatchAction = useGameStore((s) => s.dispatchAction);

  const style = SEVERITY_STYLE[event.severity];
  const Icon = style.icon;
  const facilityName = event.targetFacilityId
    ? t(getFacilityDefById(event.targetFacilityId).nameKey, undefined, game.locale)
    : null;

  const descriptionParams = {
    ...(event.params ?? {}),
    ...(facilityName ? { facility: facilityName } : {}),
  };

  const handleChoose = (choiceId: string) => {
    const ok = dispatchAction({
      type: 'RESOLVE_EVENT',
      eventId: event.id,
      choiceId,
    });
    if (ok) {
      onDismiss();
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label={t(event.titleKey, event.params, game.locale)}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) {
          onDismiss();
        }
      }}
    >
      <div
        className={`w-full max-w-xl overflow-hidden rounded-xl border ${style.border} bg-dc-surface/98 shadow-2xl shadow-black/70`}
      >
        <header className={`flex items-start justify-between gap-3 border-b border-dc-border ${style.bg} px-5 py-4`}>
          <div className="flex min-w-0 items-start gap-3">
            <div className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border ${style.border} bg-dc-bg/70 ${style.text}`}>
              <Icon className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className={`rounded px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ${style.badge}`}>
                  {t(`event.modal.severity.${event.severity}`, undefined, game.locale)}
                </span>
                <span className="text-[10px] uppercase tracking-wider text-dc-muted">
                  {t('event.modal.title', undefined, game.locale)}
                </span>
              </div>
              <h2 className="mt-1 text-base font-bold text-dc-text">
                {t(event.titleKey, descriptionParams, game.locale)}
              </h2>
            </div>
          </div>
          <button
            type="button"
            onClick={onDismiss}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-dc-border bg-dc-bg/60 text-dc-muted transition hover:text-dc-text"
            aria-label={t('common.close', undefined, game.locale)}
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        <div className="space-y-4 p-5">
          <p className="text-sm leading-relaxed text-dc-text/90">
            {t(event.descriptionKey, descriptionParams, game.locale)}
          </p>

          <div className="flex flex-wrap items-center gap-3 font-mono text-[11px] text-dc-muted">
            <span className="inline-flex items-center gap-1.5 rounded-lg border border-dc-border bg-dc-bg/70 px-2.5 py-1">
              <Clock className={`h-3.5 w-3.5 ${style.text}`} />
              <span>
                {t(
                  'event.modal.duration',
                  {
                    duration: formatDurationFromTicks(
                      event.remainingTicks,
                      game.clock.minutesPerTick,
                      game.locale,
                    ),
                  },
                  game.locale,
                )}
              </span>
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-lg border border-dc-border bg-dc-bg/70 px-2.5 py-1">
              <Building2 className="h-3.5 w-3.5 text-dc-compute" />
              <span>
                {facilityName
                  ? t('event.modal.facility', { facility: facilityName }, game.locale)
                  : t('event.modal.allFacilities', undefined, game.locale)}
              </span>
            </span>
          </div>

          <div className="space-y-2.5">
            {event.choices.map((choice) => {
              const cost = choice.costEur ?? 0;
              const affordable = cost <= 0 || game.economy.balanceEur >= cost;
              const reqNode = choice.requiresResearchId
                ? getResearchNodeById(choice.requiresResearchId)
                : undefined;
              const researchMet =
                !choice.requiresResearchId ||
                game.research.unlockedNodeIds.includes(choice.requiresResearchId);
              const disabled = !affordable || !researchMet;

              return (
                <button
                  key={choice.id}
                  type="button"
                  disabled={disabled}
                  onClick={() => handleChoose(choice.id)}
                  className={`flex w-full items-start justify-between gap-3 rounded-xl border p-3.5 text-left transition ${
                    disabled
                      ? 'cursor-not-allowed border-dc-border/50 bg-dc-bg/40 opacity-50'
                      : 'border-dc-border bg-dc-bg/80 hover:border-dc-compute hover:bg-dc-active'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-semibold text-dc-text">
                        {t(choice.labelKey, undefined, game.locale)}
                      </span>
                      {!researchMet && reqNode && (
                        <span className="inline-flex items-center gap-1 rounded bg-dc-active px-1.5 py-0.5 text-[10px] text-dc-muted">
                          <Lock className="h-3 w-3" />
                          {t(
                            'event.modal.requiresResearch',
                            { name: t(reqNode.nameKey, undefined, game.locale) },
                            game.locale,
                          )}
                        </span>
                      )}
                    </div>
                    <p className="mt-1 text-[11px] leading-snug text-dc-muted">
                      {t(choice.descriptionKey, undefined, game.locale)}
                    </p>
                  </div>
                  <span
                    className={`shrink-0 rounded-md border px-2 py-1 font-mono text-[11px] font-semibold ${
                      cost > 0
                        ? affordable
                          ? 'border-dc-energy/40 bg-dc-energy/10 text-dc-energy'
                          : 'border-dc-danger/40 bg-dc-danger/10 text-dc-danger'
                        : 'border-dc-money/40 bg-dc-money/10 text-dc-money'
                    }`}
                  >
                    {cost > 0
                      ? formatCurrencyEUR(cost, game.locale)
                      : t('event.modal.free', undefined, game.locale)}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="flex justify-end border-t border-dc-border/70 pt-3">
            <button
              type="button"
              onClick={onDismiss}
              className="rounded-lg border border-dc-border bg-dc-bg/70 px-3.5 py-1.5 text-xs font-medium text-dc-muted transition hover:bg-dc-active hover:text-dc-text"
            >
              {t('event.modal.defer', undefined, game.locale)}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
