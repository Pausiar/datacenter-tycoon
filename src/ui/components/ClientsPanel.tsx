import { useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Cpu,
  FileSignature,
  Users,
} from 'lucide-react';
import { API_PRICING_TIERS } from '@/data';
import {
  formatCurrencyEUR,
  formatNumber,
  formatPercent,
  t,
} from '@/i18n';
import type { ApiPriceTier } from '@/sim/types';
import { useGameStore } from '../store/GameStoreContext';
import { tr } from '../utils/i18nHelper';
import { getServerEffectiveGpuCount } from '../utils/simHelpers';
import { ModalShell } from './ModalShell';
import { StatBar } from './StatBar';

export function ClientsPanel() {
  const game = useGameStore((s) => s.game);
  const closeModal = useGameStore((s) => s.closeModal);
  const dispatchAction = useGameStore((s) => s.dispatchAction);

  const publishedModels = game.models.filter((m) => m.status === 'published');
  const [selectedModelId, setSelectedModelId] = useState<string>(publishedModels[0]?.id ?? '');

  const inferenceGpus = game.servers
    .filter((s) => s.workload === 'inference' && s.status !== 'faulted')
    .reduce((sum, s) => sum + getServerEffectiveGpuCount(s), 0);
  const trainingGpus = game.servers
    .filter((s) => s.workload === 'training' && s.status !== 'faulted')
    .reduce((sum, s) => sum + getServerEffectiveGpuCount(s), 0);

  const totalCapacity = publishedModels.reduce((sum, m) => sum + m.inferenceCapacityUnits, 0);
  const totalDemand = publishedModels.reduce((sum, m) => sum + m.inferenceDemandUnits, 0);
  const totalOrganicRev = publishedModels.reduce((sum, m) => sum + m.organicDailyRevenueEur, 0);
  const avgSla =
    publishedModels.length > 0
      ? (publishedModels.reduce((sum, m) => sum + m.slaRatio, 0) / publishedModels.length) * 100
      : 100;

  const activeModel =
    publishedModels.find((m) => m.id === selectedModelId) ?? publishedModels[0] ?? null;

  return (
    <ModalShell
      title={t('clients.title', undefined, game.locale)}
      subtitle={`${tr('clients.reputation', 'Reputación', 'Reputation', undefined, game.locale)}: ${Math.round(game.reputation)}/100`}
      icon={<Users className="h-4 w-4 text-dc-money" />}
      size="xl"
      onClose={closeModal}
    >
      {publishedModels.length === 0 ? (
        <div className="rounded-xl border border-dashed border-dc-border bg-dc-bg/50 p-10 text-center text-sm text-dc-muted">
          {t('clients.noPublishedModels', undefined, game.locale)}
        </div>
      ) : (
        <div className="space-y-5">
          {/* Summary KPI strip */}
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <div className="rounded-xl border border-dc-border bg-dc-bg/70 p-3">
              <span className="text-[10px] uppercase text-dc-muted">
                {t('clients.organicDemand', undefined, game.locale)}
              </span>
              <div className="mt-1 font-mono text-base font-bold tabular-nums text-dc-compute">
                {formatNumber(totalDemand, game.locale, 0)} u
              </div>
              <span className="font-mono text-[10px] text-dc-money">
                {formatCurrencyEUR(totalOrganicRev, game.locale)}
                {t('common.perDay', undefined, game.locale)}
              </span>
            </div>

            <div className="rounded-xl border border-dc-border bg-dc-bg/70 p-3">
              <span className="text-[10px] uppercase text-dc-muted">
                {t('clients.capacity', undefined, game.locale)}
              </span>
              <div className="mt-1 font-mono text-base font-bold tabular-nums text-dc-text">
                {formatNumber(totalCapacity, game.locale, 0)} u
              </div>
              <span className="flex items-center gap-1 font-mono text-[10px] text-dc-muted">
                <Cpu className="h-3 w-3 text-dc-compute" />
                {inferenceGpus} INF / {trainingGpus} TRN GPUs
              </span>
            </div>

            <div className="rounded-xl border border-dc-border bg-dc-bg/70 p-3">
              <span className="text-[10px] uppercase text-dc-muted">
                {t('clients.sla', undefined, game.locale)}
              </span>
              <div
                className={`mt-1 font-mono text-base font-bold tabular-nums ${
                  avgSla >= 90 ? 'text-dc-money' : avgSla >= 75 ? 'text-dc-energy' : 'text-dc-danger'
                }`}
              >
                {formatPercent(avgSla, game.locale, 1)}
              </div>
              <StatBar
                percent={avgSla}
                colorClass={avgSla >= 90 ? 'bg-dc-money' : avgSla >= 75 ? 'bg-dc-energy' : 'bg-dc-danger'}
                heightClass="h-1.5"
              />
            </div>

            <div className="rounded-xl border border-dc-border bg-dc-bg/70 p-3">
              <span className="text-[10px] uppercase text-dc-muted">
                {t('clients.activeContracts', undefined, game.locale)}
              </span>
              <div className="mt-1 font-mono text-base font-bold tabular-nums text-dc-money">
                {game.activeContracts.length}
              </div>
              <span className="font-mono text-[10px] text-dc-muted">
                {formatCurrencyEUR(
                  game.activeContracts.reduce((s, c) => s + c.dailyPayoutEur, 0),
                  game.locale,
                )}
                {t('common.perDay', undefined, game.locale)}
              </span>
            </div>
          </div>

          {/* API pricing selector per model */}
          <div className="rounded-xl border border-dc-border bg-dc-bg/70 p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h3 className="flex items-center gap-2 text-xs font-semibold text-dc-text">
                <Activity className="h-4 w-4 text-dc-compute" />
                <span>{tr('clients.apiPricingTitle', 'Tarifa API por modelo', 'API pricing per model', undefined, game.locale)}</span>
              </h3>
              <select
                value={activeModel?.id ?? ''}
                onChange={(e) => setSelectedModelId(e.target.value)}
                className="rounded-lg border border-dc-border bg-dc-surface px-2.5 py-1 text-xs text-dc-text"
              >
                {publishedModels.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name} ({m.size})
                  </option>
                ))}
              </select>
            </div>

            {activeModel && (
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                {API_PRICING_TIERS.map((tier) => {
                  const selected = activeModel.priceTier === tier.id;
                  return (
                    <button
                      key={tier.id}
                      type="button"
                      onClick={() =>
                        dispatchAction({
                          type: 'SET_MODEL_PRICE_TIER',
                          modelId: activeModel.id,
                          priceTier: tier.id as ApiPriceTier,
                        })
                      }
                      className={`rounded-lg border p-3 text-left transition ${
                        selected
                          ? 'border-dc-money bg-dc-money/15 text-dc-text'
                          : 'border-dc-border bg-dc-surface text-dc-muted hover:text-dc-text'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-dc-text">
                          {t(tier.nameKey, undefined, game.locale)}
                        </span>
                        {selected && <CheckCircle2 className="h-3.5 w-3.5 text-dc-money" />}
                      </div>
                      <div className="mt-1 font-mono text-xs text-dc-money">
                        {t(
                          'clients.pricePerM',
                          {
                            price: formatCurrencyEUR(tier.pricePerMillionTokensEur, game.locale, {
                              minimumFractionDigits: 2,
                              maximumFractionDigits: 2,
                            }),
                          },
                          game.locale,
                        )}
                      </div>
                      <div className="mt-1 font-mono text-[10px] text-dc-muted">
                        ×{tier.demandMultiplier.toFixed(2)} {tr('clients.demandMult', 'demanda', 'demand', undefined, game.locale)}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Available Contract Offers */}
          <div>
            <h3 className="mb-2.5 flex items-center gap-2 text-xs font-semibold text-dc-text">
              <FileSignature className="h-4 w-4 text-dc-energy" />
              <span>{t('clients.availableContracts', undefined, game.locale)}</span>
            </h3>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {game.availableOffers.map((offer) => {
                const candidateModel =
                  publishedModels.find(
                    (m) =>
                      m.specialty === offer.requiredSpecialty &&
                      (m.finalQuality?.overall ?? m.estimatedQuality.overall) >= offer.minQuality,
                  ) ?? publishedModels[0];
                const meetsReq =
                  candidateModel &&
                  candidateModel.specialty === offer.requiredSpecialty &&
                  (candidateModel.finalQuality?.overall ?? candidateModel.estimatedQuality.overall) >=
                    offer.minQuality;

                return (
                  <div
                    key={offer.offerId}
                    className="flex flex-col justify-between rounded-xl border border-dc-border bg-dc-bg/70 p-3.5"
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <h4 className="text-xs font-semibold text-dc-text">
                            {offer.clientName}
                          </h4>
                          <span className="text-[10px] text-dc-muted">
                            {t(`ai.specialty.${offer.requiredSpecialty}`, undefined, game.locale)} ·{' '}
                            {t('clients.minQuality', { quality: offer.minQuality }, game.locale)}
                          </span>
                        </div>
                        <span className="rounded bg-dc-active px-1.5 py-0.5 font-mono text-[10px] text-dc-energy">
                          T{offer.tier}
                        </span>
                      </div>
                      <div className="mt-2.5 flex flex-wrap gap-3 font-mono text-[11px]">
                        <span className="text-dc-money">
                          {formatCurrencyEUR(offer.dailyPayoutEur, game.locale)}
                          {t('common.perDay', undefined, game.locale)}
                        </span>
                        <span className="text-dc-compute">{offer.demandUnits} u</span>
                        <span className="text-dc-muted">{offer.durationDays} d</span>
                      </div>
                    </div>
                    <div className="mt-3 flex items-center justify-between gap-2 border-t border-dc-border/60 pt-2.5">
                      <span className="text-[10px] text-dc-muted">
                        {meetsReq
                          ? candidateModel.name
                          : t('error.contractIncompatible', undefined, game.locale)}
                      </span>
                      <button
                        type="button"
                        disabled={!meetsReq || !candidateModel}
                        onClick={() =>
                          candidateModel &&
                          dispatchAction({
                            type: 'ACCEPT_CONTRACT',
                            offerId: offer.offerId,
                            modelId: candidateModel.id,
                          })
                        }
                        className="rounded-lg bg-dc-money px-3 py-1 text-[11px] font-semibold text-dc-bg hover:brightness-110 disabled:opacity-40"
                      >
                        {t('clients.acceptContract', undefined, game.locale)}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Active Contracts */}
          <div>
            <h3 className="mb-2.5 text-xs font-semibold text-dc-text">
              {t('clients.activeContracts', undefined, game.locale)} ({game.activeContracts.length})
            </h3>
            {game.activeContracts.length === 0 ? (
              <div className="rounded-xl border border-dashed border-dc-border bg-dc-bg/40 p-6 text-center text-xs text-dc-muted">
                {t('common.none', undefined, game.locale)}
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {game.activeContracts.map((contract) => {
                  const slaPct = contract.lastSlaRatio * 100;
                  const atRisk = contract.strikes > 0 || slaPct < 90;
                  return (
                    <div
                      key={contract.id}
                      className={`rounded-xl border p-3.5 ${
                        atRisk
                          ? 'border-dc-danger/50 bg-dc-danger/5'
                          : 'border-dc-money/40 bg-dc-bg/70'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <h4 className="text-xs font-semibold text-dc-text">
                            {contract.clientName}
                          </h4>
                          <span className="font-mono text-[10px] text-dc-muted">
                            {t('clients.daysRemaining', { days: contract.daysRemaining }, game.locale)} ·{' '}
                            {formatCurrencyEUR(contract.dailyPayoutEur, game.locale)}
                            {t('common.perDay', undefined, game.locale)}
                          </span>
                        </div>
                        <span
                          className={`flex items-center gap-1 rounded px-1.5 py-0.5 font-mono text-[10px] ${
                            contract.strikes > 0
                              ? 'bg-dc-danger/20 text-dc-danger'
                              : 'bg-dc-money/15 text-dc-money'
                          }`}
                        >
                          {atRisk && <AlertTriangle className="h-3 w-3" />}
                          {t(
                            'clients.strikes',
                            { count: contract.strikes, max: contract.maxStrikes },
                            game.locale,
                          )}
                        </span>
                      </div>
                      <div className="mt-2.5">
                        <StatBar
                          label={t('clients.sla', undefined, game.locale)}
                          valueText={formatPercent(slaPct, game.locale, 1)}
                          percent={slaPct}
                          colorClass={slaPct >= 90 ? 'bg-dc-money' : 'bg-dc-danger'}
                          heightClass="h-1.5"
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}
    </ModalShell>
  );
}
