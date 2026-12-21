import { CheckCircle2, Database, ShieldCheck, ShoppingCart } from 'lucide-react';
import { DATASETS } from '@/data';
import { formatCurrencyEUR, formatNumber, t } from '@/i18n';
import { useGameStore } from '../store/GameStoreContext';
import { tr } from '../utils/i18nHelper';
import { ModalShell } from './ModalShell';
import { StatBar } from './StatBar';

const DATASET_META: Record<string, { diversity: number; freshness: number; licenseEs: string; licenseEn: string }> = {
  dataset_web_public: { diversity: 62, freshness: 55, licenseEs: 'Dominio público / CC0', licenseEn: 'Public domain / CC0' },
  dataset_open_code: { diversity: 74, freshness: 78, licenseEs: 'MIT / Apache 2.0', licenseEn: 'MIT / Apache 2.0' },
  dataset_curated_dialogues: { diversity: 82, freshness: 80, licenseEs: 'Comercial estándar', licenseEn: 'Standard commercial' },
  dataset_stem_reasoning: { diversity: 79, freshness: 86, licenseEs: 'Académica + comercial', licenseEn: 'Academic + commercial' },
  dataset_enterprise_licensed: { diversity: 92, freshness: 94, licenseEs: 'Licencia empresarial', licenseEn: 'Enterprise licensed' },
};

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
          const affordable = game.economy.balanceEur >= ds.priceEur;
          const meta = DATASET_META[ds.id] ?? {
            diversity: 70,
            freshness: 70,
            licenseEs: 'Comercial',
            licenseEn: 'Commercial',
          };

          return (
            <div
              key={ds.id}
              className={`flex flex-col justify-between rounded-xl border p-4 transition ${
                owned
                  ? 'border-dc-money/45 bg-dc-bg/80'
                  : 'border-dc-border bg-dc-bg/65'
              }`}
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <h3 className="text-sm font-semibold text-dc-text">
                    {t(ds.nameKey, undefined, game.locale)}
                  </h3>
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

                <div className="mt-3 space-y-2">
                  <StatBar
                    label={t('datasets.quality', undefined, game.locale)}
                    valueText={`${ds.quality}/100`}
                    percent={ds.quality}
                    colorClass="bg-dc-compute"
                    heightClass="h-1.5"
                  />
                  <StatBar
                    label={tr('datasets.diversity', 'Diversidad', 'Diversity', undefined, game.locale)}
                    valueText={`${meta.diversity}%`}
                    percent={meta.diversity}
                    colorClass="bg-dc-ai"
                    heightClass="h-1.5"
                  />
                  <StatBar
                    label={tr('datasets.freshness', 'Actualización', 'Freshness', undefined, game.locale)}
                    valueText={`${meta.freshness}%`}
                    percent={meta.freshness}
                    colorClass="bg-dc-money"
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
                      {ds.specialtyBonus === 'general'
                        ? t('datasets.specialty.general', undefined, game.locale)
                        : t(`ai.specialty.${ds.specialtyBonus}`, undefined, game.locale)}
                      {ds.specialtyBonusPoints > 0 ? ` +${ds.specialtyBonusPoints}` : ''}
                    </span>
                  </div>
                </div>

                <div className="mt-2 flex items-center gap-1.5 text-[10px] text-dc-muted">
                  <ShieldCheck className="h-3.5 w-3.5 text-dc-money" />
                  <span>{game.locale === 'en' ? meta.licenseEn : meta.licenseEs}</span>
                </div>
              </div>

              <div className="mt-4 flex items-center justify-between gap-2 border-t border-dc-border/70 pt-3">
                <span className="font-mono text-sm font-bold text-dc-money">
                  {ds.priceEur === 0
                    ? t('common.free', undefined, game.locale)
                    : formatCurrencyEUR(ds.priceEur, game.locale)}
                </span>
                {!owned && (
                  <button
                    type="button"
                    disabled={!affordable}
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
