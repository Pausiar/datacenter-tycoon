import { CheckCircle2, Code2, Database, MessageSquare, ShoppingCart, Sparkles } from 'lucide-react';
import { DATASETS, getResearchNodeById } from '@/data';
import { formatCurrencyEUR, formatNumber, t } from '@/i18n';
import { getEffectiveDatasetPrice } from '@/sim/availability';
import { hasResearch } from '@/sim/research';
import type { DatasetDefinition } from '@/sim/types';
import { useGameStore } from '../store/GameStoreContext';
import { ModalShell } from './ModalShell';
import { StatBar } from './StatBar';

function specialtyIcon(dataset: DatasetDefinition) {
  if (dataset.specialtyBonus === 'coding') return Code2;
  if (dataset.specialtyBonus === 'conversational') return MessageSquare;
  if (dataset.specialtyBonus === 'reasoning') return Sparkles;
  return Database;
}

export function DatasetsPanel() {
  const game = useGameStore((s) => s.game);
  const closeModal = useGameStore((s) => s.closeModal);
  const dispatchAction = useGameStore((s) => s.dispatchAction);

  return (
    <ModalShell
      title={t('datasets.title', undefined, game.locale)}
      subtitle={`${game.ownedDatasetIds.length}/${DATASETS.length} ${t('common.owned', undefined, game.locale).toLowerCase()} · ${formatCurrencyEUR(game.economy.balanceEur, game.locale)}`}
      icon={<Database className="h-4 w-4" />}
      size="xl"
      onClose={closeModal}
    >
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
        {DATASETS.map((ds) => {
          const owned = game.ownedDatasetIds.includes(ds.id);
          const researchLocked = Boolean(
            ds.requiresResearchId && !hasResearch(game, ds.requiresResearchId),
          );
          const effectivePrice = getEffectiveDatasetPrice(game, ds);
          const discounted = effectivePrice < ds.priceEur && ds.priceEur > 0;
          const affordable = game.economy.balanceEur >= effectivePrice;
          const disabled = !owned && (researchLocked || !affordable);
          const researchName = ds.requiresResearchId
            ? t(
                getResearchNodeById(ds.requiresResearchId)?.nameKey ?? 'common.locked',
                undefined,
                game.locale,
              )
            : '';
          const Icon = specialtyIcon(ds);
          const specialtyLabel =
            ds.specialtyBonus === 'general'
              ? t('datasets.specialty.general', undefined, game.locale)
              : t(`ai.specialty.${ds.specialtyBonus}`, undefined, game.locale);

          return (
            <div
              key={ds.id}
              className={`flex flex-col justify-between rounded-xl border p-4 transition ${
                owned
                  ? 'border-dc-money/45 bg-dc-bg/80'
                  : disabled
                    ? 'border-dc-border/50 bg-dc-bg/40 opacity-60 grayscale-[35%]'
                    : 'border-dc-border bg-dc-bg/65'
              }`}
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div className="flex min-w-0 items-start gap-2">
                    <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-dc-border bg-dc-surface text-dc-compute">
                      <Icon className="h-3.5 w-3.5" />
                    </span>
                    <div className="min-w-0">
                      <h3 className="text-sm font-semibold text-dc-text">
                        {t(ds.nameKey, undefined, game.locale)}
                      </h3>
                      <span className="text-[10px] text-dc-muted">{specialtyLabel}</span>
                    </div>
                  </div>
                  {owned && (
                    <span className="flex shrink-0 items-center gap-1 rounded-full bg-dc-money/15 px-2 py-0.5 text-[10px] font-semibold text-dc-money">
                      <CheckCircle2 className="h-3 w-3" />
                      {t('common.owned', undefined, game.locale)}
                    </span>
                  )}
                </div>
                <p className="mt-1.5 text-xs leading-relaxed text-dc-muted">
                  {t(ds.descriptionKey, undefined, game.locale)}
                </p>

                {!owned && (researchLocked || !affordable) && (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {researchLocked && (
                      <span className="rounded-full border border-dc-energy/40 bg-dc-energy/10 px-2 py-0.5 text-[10px] font-medium text-dc-energy">
                        {t('datasets.locked', undefined, game.locale)} ·{' '}
                        {t('availability.researchLocked', { name: researchName }, game.locale)}
                      </span>
                    )}
                    {!researchLocked && !affordable && (
                      <span className="rounded-full border border-dc-danger/40 bg-dc-danger/10 px-2 py-0.5 text-[10px] font-medium text-dc-danger">
                        {t(
                          'availability.insufficientFunds',
                          {
                            shortfall: formatCurrencyEUR(
                              Math.max(0, effectivePrice - game.economy.balanceEur),
                              game.locale,
                            ),
                          },
                          game.locale,
                        )}
                      </span>
                    )}
                  </div>
                )}

                <div className="mt-3 space-y-2">
                  <StatBar
                    label={t('datasets.quality', undefined, game.locale)}
                    valueText={`${ds.quality}/100`}
                    percent={ds.quality}
                    colorClass="bg-dc-compute"
                    heightClass="h-1.5"
                  />
                </div>

                <div className="mt-3 grid grid-cols-2 gap-2 font-mono text-[11px]">
                  <div className="rounded-lg border border-dc-border/70 bg-dc-surface/70 px-2 py-1.5">
                    <span className="block text-[9px] uppercase text-dc-muted">
                      {t('datasets.size', undefined, game.locale)}
                    </span>
                    <span className="text-dc-text">{formatNumber(ds.sizeTb, game.locale, 1)} TB</span>
                  </div>
                  <div className="rounded-lg border border-dc-border/70 bg-dc-surface/70 px-2 py-1.5">
                    <span className="block text-[9px] uppercase text-dc-muted">
                      {t('datasets.bonus', undefined, game.locale)}
                    </span>
                    <span className="text-dc-ai">
                      {specialtyLabel}
                      {ds.specialtyBonusPoints > 0 ? ` +${ds.specialtyBonusPoints}` : ''}
                    </span>
                  </div>
                </div>
              </div>

              <div className="mt-4 flex items-center justify-between gap-2 border-t border-dc-border/70 pt-3">
                <div className="font-mono text-sm font-bold text-dc-money">
                  {ds.priceEur === 0 ? (
                    t('common.free', undefined, game.locale)
                  ) : (
                    <>
                      {discounted && (
                        <span className="mr-1.5 text-[11px] font-medium text-dc-muted line-through">
                          {formatCurrencyEUR(ds.priceEur, game.locale)}
                        </span>
                      )}
                      <span>
                        {t(
                          'datasets.discountedPrice',
                          { eur: formatCurrencyEUR(effectivePrice, game.locale) },
                          game.locale,
                        )}
                      </span>
                    </>
                  )}
                </div>
                {!owned && (
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() => dispatchAction({ type: 'BUY_DATASET', datasetId: ds.id })}
                    className="flex items-center gap-1.5 rounded-lg bg-dc-compute px-3 py-1.5 text-xs font-semibold text-dc-bg transition hover:brightness-110 disabled:opacity-40"
                  >
                    <ShoppingCart className="h-3.5 w-3.5" />
                    <span>{t('common.buy', undefined, game.locale)}</span>
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </ModalShell>
  );
}
