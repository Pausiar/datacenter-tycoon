import { useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Cpu,
  FileSignature,
  Info,
  Server,
  ShieldAlert,
  Users,
  XCircle,
} from 'lucide-react';
import { API_PRICING_TIERS, ORGANIC_API_PARAMS, getApiPricingTier } from '@/data';
import {
  formatCurrencyEUR,
  formatNumber,
  formatPercent,
  t,
} from '@/i18n';
import { SIM_CONSTANTS } from '@/sim/contracts';
import type {
  ActiveContract,
  ApiPriceTier,
  ContractHealthDiagnostic,
  GameState,
} from '@/sim/types';
import { useGameStore } from '../store/GameStoreContext';
import { tr } from '../utils/i18nHelper';
import { getServerEffectiveGpuCount } from '../utils/simHelpers';
import { ModalShell } from './ModalShell';
import { StatBar } from './StatBar';

function evaluateContractHealthLocal(
  state: GameState,
  contract: ActiveContract,
): ContractHealthDiagnostic {
  const model = state.models.find((m) => m.id === contract.assignedModelId);
  const slaThreshold = SIM_CONSTANTS.SLA_PENALTY_THRESHOLD;
  const graceDaysRemaining = Math.max(0, contract.graceDaysRemaining ?? 0);
  const inGracePeriod = graceDaysRemaining > 0;
  const ddosActive = state.events.activeEvents.some(
    (ev) => ev.kind === 'cyber_attack' && !ev.resolved && ev.remainingTicks > 0,
  );

  if (!model || model.status !== 'published') {
    return {
      contractId: contract.id,
      modelExists: false,
      modelName: model?.name ?? null,
      specialtyOk: false,
      actualSpecialty: model?.specialty ?? null,
      qualityOk: false,
      actualQuality: model ? (model.finalQuality?.overall ?? model.estimatedQuality.overall) : 0,
      requiredQuality: contract.minQuality,
      inferenceServersCount: 0,
      faultedInferenceServersCount: 0,
      hasInferenceServers: false,
      capacityUnits: 0,
      organicDemandUnits: 0,
      contractDemandUnits: contract.demandUnits,
      totalDemandUnits: contract.demandUnits,
      liveSlaRatio: 0,
      slaThreshold,
      slaOk: false,
      throttledOrOverloaded: false,
      ddosActive,
      inGracePeriod,
      graceDaysRemaining,
      primaryFixHintCode: 'clients.hint.modelMissing',
    };
  }

  const actualQuality = model.finalQuality?.overall ?? model.estimatedQuality.overall;
  const specialtyOk = model.specialty === contract.requiredSpecialty;
  const qualityOk = actualQuality >= contract.minQuality;

  const assignedInference = state.servers.filter(
    (s) => s.workload === 'inference' && s.assignedProjectId === model.id,
  );
  const activeInference = assignedInference.filter((s) => s.status !== 'faulted');
  const faultedInferenceServersCount = assignedInference.length - activeInference.length;
  const inferenceServersCount = activeInference.length;
  const hasInferenceServers = inferenceServersCount > 0;

  const throttledOrOverloaded = activeInference.some((s) => {
    const tel = state.facilities[s.facilityId]?.telemetry;
    return (
      s.status === 'throttled' ||
      Boolean(
        tel &&
          (tel.throttleFactor < 0.99 ||
            tel.powerCapFactor < 0.99 ||
            tel.powerOverloaded ||
            tel.powerOutageActive),
      )
    );
  });

  const contractDemandUnits = state.activeContracts
    .filter((c) => c.assignedModelId === model.id)
    .reduce((sum, c) => sum + c.demandUnits, 0);

  let organicDemandUnits = 0;
  if (model.inferenceDemandUnits > 0) {
    organicDemandUnits = Math.max(0, model.inferenceDemandUnits - contractDemandUnits);
  } else {
    const publishedCount = Math.max(
      1,
      state.models.filter((m) => m.status === 'published').length,
    );
    const tierCfg = getApiPricingTier(model.priceTier);
    const effectiveShare = Math.max(0.5, state.playerMarketSharePct);
    organicDemandUnits =
      ((effectiveShare * ORGANIC_API_PARAMS.baseDemandPerSharePct) /
        Math.sqrt(publishedCount)) *
      tierCfg.demandMultiplier *
      (0.6 + actualQuality * ORGANIC_API_PARAMS.qualityDemandScale);
  }

  organicDemandUnits = Math.round(organicDemandUnits * 100) / 100;
  const totalDemandUnits = Math.round((organicDemandUnits + contractDemandUnits) * 100) / 100;
  const capacityUnits = Math.round(model.inferenceCapacityUnits * 100) / 100;
  const liveSlaRatio = Math.max(0, Math.min(1, model.slaRatio));
  const slaOk = liveSlaRatio >= slaThreshold;

  let primaryFixHintCode: ContractHealthDiagnostic['primaryFixHintCode'] =
    'clients.hint.allGood';
  if (!hasInferenceServers) {
    primaryFixHintCode = 'clients.hint.noInferenceServers';
  } else if (faultedInferenceServersCount > 0 && !slaOk) {
    primaryFixHintCode = 'clients.hint.serversFaulted';
  } else if (ddosActive && !slaOk) {
    primaryFixHintCode = 'clients.hint.ddosActive';
  } else if (throttledOrOverloaded && !slaOk) {
    primaryFixHintCode = 'clients.hint.thermalOrPowerThrottle';
  } else if (!slaOk) {
    primaryFixHintCode = 'clients.hint.insufficientCapacity';
  }

  return {
    contractId: contract.id,
    modelExists: true,
    modelName: model.name,
    specialtyOk,
    actualSpecialty: model.specialty,
    qualityOk,
    actualQuality,
    requiredQuality: contract.minQuality,
    inferenceServersCount,
    faultedInferenceServersCount,
    hasInferenceServers,
    capacityUnits,
    organicDemandUnits,
    contractDemandUnits,
    totalDemandUnits,
    liveSlaRatio,
    slaThreshold,
    slaOk,
    throttledOrOverloaded,
    ddosActive,
    inGracePeriod,
    graceDaysRemaining,
    primaryFixHintCode,
  };
}

function ChecklistRow({ ok, label }: { ok: boolean; label: string }) {
  return (
    <div className="flex items-center gap-1.5 text-[11px]">
      {ok ? (
        <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-dc-money" />
      ) : (
        <XCircle className="h-3.5 w-3.5 shrink-0 text-dc-danger" />
      )}
      <span className={ok ? 'text-dc-text/90' : 'font-medium text-dc-danger'}>{label}</span>
    </div>
  );
}

export function ClientsPanel() {
  const game = useGameStore((s) => s.game);
  const closeModal = useGameStore((s) => s.closeModal);
  const dispatchAction = useGameStore((s) => s.dispatchAction);

  const publishedModels = game.models.filter((m) => m.status === 'published');
  const [selectedModelId, setSelectedModelId] = useState<string>(publishedModels[0]?.id ?? '');

  const idleServers = game.servers.filter(
    (s) => s.workload === 'idle' && s.status !== 'faulted',
  );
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
  const slaThresholdPct = Math.round(SIM_CONSTANTS.SLA_PENALTY_THRESHOLD * 100);

  const activeModel =
    publishedModels.find((m) => m.id === selectedModelId) ?? publishedModels[0] ?? null;

  const handleAssignIdleServers = (modelId: string) => {
    for (const s of idleServers) {
      dispatchAction({
        type: 'ASSIGN_SERVER_WORKLOAD',
        serverId: s.id,
        workload: 'inference',
        projectId: modelId,
      });
    }
  };

  return (
    <ModalShell
      title={t('clients.title', undefined, game.locale)}
      subtitle={`${tr('clients.reputation', 'Reputación', 'Reputation', undefined, game.locale)}: ${Math.round(game.reputation)}/100`}
      icon={<Users className="h-4 w-4 text-dc-money" />}
      size="xl"
      onClose={closeModal}
    >
      {publishedModels.length === 0 && game.activeContracts.length === 0 ? (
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
                {t('clients.liveSla', undefined, game.locale)}
              </span>
              <div
                className={`mt-1 font-mono text-base font-bold tabular-nums ${
                  avgSla >= slaThresholdPct
                    ? 'text-dc-money'
                    : avgSla >= 70
                      ? 'text-dc-energy'
                      : 'text-dc-danger'
                }`}
              >
                {formatPercent(avgSla, game.locale, 1)}
              </div>
              <StatBar
                percent={avgSla}
                colorClass={
                  avgSla >= slaThresholdPct
                    ? 'bg-dc-money'
                    : avgSla >= 70
                      ? 'bg-dc-energy'
                      : 'bg-dc-danger'
                }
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
          {publishedModels.length > 0 && (
            <div className="rounded-xl border border-dc-border bg-dc-bg/70 p-4">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <h3 className="flex items-center gap-2 text-xs font-semibold text-dc-text">
                  <Activity className="h-4 w-4 text-dc-compute" />
                  <span>
                    {tr(
                      'clients.apiPricingTitle',
                      'Tarifa API por modelo',
                      'API pricing per model',
                      undefined,
                      game.locale,
                    )}
                  </span>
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
                              price: formatCurrencyEUR(
                                tier.pricePerMillionTokensEur,
                                game.locale,
                                {
                                  minimumFractionDigits: 2,
                                  maximumFractionDigits: 2,
                                },
                              ),
                            },
                            game.locale,
                          )}
                        </div>
                        <div className="mt-1 font-mono text-[10px] text-dc-muted">
                          ×{tier.demandMultiplier.toFixed(2)}{' '}
                          {tr(
                            'clients.demandMult',
                            'demanda',
                            'demand',
                            undefined,
                            game.locale,
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* Available Contract Offers */}
          {publishedModels.length > 0 && (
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
                  const meetsReq = Boolean(
                    candidateModel &&
                      candidateModel.specialty === offer.requiredSpecialty &&
                      (candidateModel.finalQuality?.overall ??
                        candidateModel.estimatedQuality.overall) >= offer.minQuality,
                  );
                  const candidateInfCount = candidateModel
                    ? game.servers.filter(
                        (s) =>
                          s.workload === 'inference' &&
                          s.assignedProjectId === candidateModel.id &&
                          s.status !== 'faulted',
                      ).length
                    : 0;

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
                              {t(`ai.specialty.${offer.requiredSpecialty}`, undefined, game.locale)}{' '}
                              ·{' '}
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
                        {meetsReq && candidateInfCount === 0 && (
                          <div className="mt-2.5 flex items-start gap-1.5 rounded-lg border border-dc-energy/40 bg-dc-energy/10 px-2.5 py-1.5 text-[10px] text-dc-energy">
                            <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" />
                            <span>
                              {t('clients.offerNoInferenceWarning', undefined, game.locale)}
                            </span>
                          </div>
                        )}
                      </div>
                      <div className="mt-3 flex items-center justify-between gap-2 border-t border-dc-border/60 pt-2.5">
                        <span className="truncate text-[10px] text-dc-muted">
                          {meetsReq
                            ? candidateModel?.name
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
                          className="shrink-0 rounded-lg bg-dc-money px-3 py-1 text-[11px] font-semibold text-dc-bg hover:brightness-110 disabled:opacity-40"
                        >
                          {t('clients.acceptContract', undefined, game.locale)}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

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
              <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
                {game.activeContracts.map((contract) => {
                  const diag = evaluateContractHealthLocal(game, contract);
                  const slaPct = diag.liveSlaRatio * 100;
                  const thresholdPct = Math.round(diag.slaThreshold * 100);
                  const isHealthy = diag.slaOk && contract.strikes === 0;
                  const isRecovering = diag.slaOk && contract.strikes > 0;
                  const isGraceFailing = !diag.slaOk && diag.inGracePeriod;
                  const isFailing = !diag.slaOk && !diag.inGracePeriod;

                  const cardToneClass = isHealthy
                    ? 'border-dc-money/45 bg-dc-bg/70'
                    : isRecovering
                      ? 'border-dc-energy/50 bg-dc-energy/5'
                      : isGraceFailing
                        ? 'border-dc-compute/50 bg-dc-compute/5'
                        : 'border-dc-danger/55 bg-dc-danger/5';

                  const strikeRatio =
                    contract.maxStrikes > 0 ? contract.strikes / contract.maxStrikes : 0;
                  const strikeBadgeClass =
                    contract.strikes === 0
                      ? 'bg-dc-money/15 text-dc-money'
                      : isRecovering || (strikeRatio < 0.6 && !isFailing)
                        ? 'bg-dc-energy/20 text-dc-energy'
                        : 'bg-dc-danger/20 text-dc-danger';

                  const hintToneClass = diag.slaOk
                    ? 'border-dc-money/40 bg-dc-money/10 text-dc-money'
                    : diag.inGracePeriod
                      ? 'border-dc-compute/40 bg-dc-compute/10 text-dc-compute'
                      : 'border-dc-danger/45 bg-dc-danger/10 text-dc-danger';

                  return (
                    <div
                      key={contract.id}
                      className={`flex flex-col gap-3 rounded-xl border p-4 ${cardToneClass}`}
                    >
                      {/* Top header */}
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <h4 className="truncate text-sm font-semibold text-dc-text">
                              {contract.clientName}
                            </h4>
                            <span className="rounded bg-dc-active px-1.5 py-0.5 font-mono text-[10px] text-dc-energy">
                              T{contract.tier}
                            </span>
                            {diag.inGracePeriod && (
                              <span className="inline-flex items-center gap-1 rounded bg-dc-compute/20 px-1.5 py-0.5 font-mono text-[10px] font-medium text-dc-compute">
                                <Clock className="h-3 w-3" />
                                {t(
                                  'clients.gracePeriodBadge',
                                  { days: diag.graceDaysRemaining },
                                  game.locale,
                                )}
                              </span>
                            )}
                          </div>
                          <span className="mt-0.5 block font-mono text-[11px] text-dc-muted">
                            {t('clients.daysRemaining', { days: contract.daysRemaining }, game.locale)}{' '}
                            ·{' '}
                            <span className="text-dc-money">
                              {formatCurrencyEUR(contract.dailyPayoutEur, game.locale)}
                              {t('common.perDay', undefined, game.locale)}
                            </span>
                          </span>
                        </div>

                        <div className="flex flex-col items-end gap-1">
                          <span
                            className={`flex items-center gap-1 rounded px-2 py-0.5 font-mono text-[10px] font-medium ${strikeBadgeClass}`}
                          >
                            {isFailing && <AlertTriangle className="h-3 w-3" />}
                            {t(
                              'clients.strikes',
                              { count: contract.strikes, max: contract.maxStrikes },
                              game.locale,
                            )}
                          </span>
                          {isRecovering && (
                            <span className="text-[10px] font-medium text-dc-energy">
                              {t('clients.slaOkClearingStrikes', undefined, game.locale)}
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Requested specs always visible */}
                      <div className="rounded-lg border border-dc-border/70 bg-dc-surface/70 p-2.5">
                        <span className="mb-1.5 block text-[10px] font-semibold uppercase tracking-wide text-dc-muted">
                          {t('clients.requiredSpecs', undefined, game.locale)}
                        </span>
                        <div className="grid grid-cols-3 gap-2 text-[11px]">
                          <div>
                            <span className="block text-[9px] uppercase text-dc-muted">
                              {t('clients.requiredSpecialty', undefined, game.locale)}
                            </span>
                            <span className="font-medium text-dc-text">
                              {t(
                                `ai.specialty.${contract.requiredSpecialty}`,
                                undefined,
                                game.locale,
                              )}
                            </span>
                          </div>
                          <div>
                            <span className="block text-[9px] uppercase text-dc-muted">
                              {t('clients.requiredQuality', undefined, game.locale)}
                            </span>
                            <span className="font-mono font-semibold text-dc-text">
                              {contract.minQuality}+
                            </span>
                          </div>
                          <div>
                            <span className="block text-[9px] uppercase text-dc-muted">
                              {t('clients.requiredDemand', undefined, game.locale)}
                            </span>
                            <span className="font-mono font-semibold text-dc-compute">
                              {formatNumber(contract.demandUnits, game.locale, 0)} u
                            </span>
                          </div>
                        </div>

                        {/* Model reassignment dropdown */}
                        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-dc-border/60 pt-2">
                          <label className="text-[10px] uppercase text-dc-muted">
                            {t('clients.assignedModel', undefined, game.locale)}
                          </label>
                          <select
                            aria-label={t('clients.reassignModel', undefined, game.locale)}
                            value={diag.modelExists ? contract.assignedModelId : ''}
                            onChange={(e) => {
                              if (!e.target.value) return;
                              dispatchAction({
                                type: 'REASSIGN_CONTRACT_MODEL',
                                contractId: contract.id,
                                modelId: e.target.value,
                              });
                            }}
                            className="max-w-full rounded-lg border border-dc-border bg-dc-bg px-2 py-1 text-[11px] text-dc-text outline-none focus:border-dc-compute"
                          >
                            {!diag.modelExists && (
                              <option value="">
                                {t('common.none', undefined, game.locale)}
                              </option>
                            )}
                            {publishedModels.map((m) => {
                              const mq = m.finalQuality?.overall ?? m.estimatedQuality.overall;
                              const compatible =
                                m.specialty === contract.requiredSpecialty &&
                                mq >= contract.minQuality;
                              return (
                                <option key={m.id} value={m.id} disabled={!compatible}>
                                  {m.name} ({m.size} ·{' '}
                                  {t(`ai.specialty.${m.specialty}`, undefined, game.locale)} · Q
                                  {mq})
                                  {compatible ? '' : ` — ${t('common.locked', undefined, game.locale)}`}
                                </option>
                              );
                            })}
                          </select>
                        </div>
                      </div>

                      {/* Live SLA bar + capacity breakdown */}
                      <div className="space-y-1.5">
                        <StatBar
                          label={`${t('clients.liveSla', undefined, game.locale)} (${t('clients.slaTarget', { pct: thresholdPct }, game.locale)})`}
                          valueText={formatPercent(slaPct, game.locale, 1)}
                          percent={slaPct}
                          colorClass={
                            diag.slaOk
                              ? 'bg-dc-money'
                              : diag.inGracePeriod
                                ? 'bg-dc-compute'
                                : 'bg-dc-danger'
                          }
                          heightClass="h-2"
                        />
                        <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[10px] text-dc-muted">
                          <span>
                            {t(
                              'clients.breakdown.capacityVsDemand',
                              {
                                cap: formatNumber(diag.capacityUnits, game.locale, 0),
                                demand: formatNumber(diag.totalDemandUnits, game.locale, 0),
                              },
                              game.locale,
                            )}
                          </span>
                          <span>
                            {t(
                              'clients.breakdown.organicDemand',
                              { units: formatNumber(diag.organicDemandUnits, game.locale, 0) },
                              game.locale,
                            )}{' '}
                            ·{' '}
                            {t(
                              'clients.breakdown.contractDemand',
                              { units: formatNumber(diag.contractDemandUnits, game.locale, 0) },
                              game.locale,
                            )}
                          </span>
                        </div>
                      </div>

                      {/* Per-criterion diagnostic checklist */}
                      <div className="grid grid-cols-1 gap-1.5 rounded-lg border border-dc-border/60 bg-dc-bg/50 p-2.5 sm:grid-cols-2">
                        <ChecklistRow
                          ok={diag.modelExists}
                          label={`${t('clients.assignedModel', undefined, game.locale)}: ${
                            diag.modelName ?? t('common.none', undefined, game.locale)
                          }`}
                        />
                        <ChecklistRow
                          ok={diag.specialtyOk}
                          label={t(
                            'clients.checklist.specialty',
                            {
                              actual: diag.actualSpecialty
                                ? t(`ai.specialty.${diag.actualSpecialty}`, undefined, game.locale)
                                : '—',
                              required: t(
                                `ai.specialty.${contract.requiredSpecialty}`,
                                undefined,
                                game.locale,
                              ),
                            },
                            game.locale,
                          )}
                        />
                        <ChecklistRow
                          ok={diag.qualityOk}
                          label={t(
                            'clients.checklist.quality',
                            {
                              actual: diag.actualQuality,
                              required: diag.requiredQuality,
                            },
                            game.locale,
                          )}
                        />
                        <ChecklistRow
                          ok={diag.hasInferenceServers}
                          label={t(
                            'clients.checklist.inferenceServers',
                            { count: diag.inferenceServersCount },
                            game.locale,
                          )}
                        />
                        <ChecklistRow
                          ok={
                            diag.totalDemandUnits > 0
                              ? diag.capacityUnits >= diag.totalDemandUnits * diag.slaThreshold
                              : true
                          }
                          label={t(
                            'clients.checklist.capacity',
                            {
                              cap: formatNumber(diag.capacityUnits, game.locale, 0),
                              demand: formatNumber(diag.totalDemandUnits, game.locale, 0),
                            },
                            game.locale,
                          )}
                        />
                        <ChecklistRow
                          ok={diag.slaOk}
                          label={t(
                            'clients.checklist.sla',
                            {
                              actual: Math.round(slaPct),
                              target: thresholdPct,
                            },
                            game.locale,
                          )}
                        />
                      </div>

                      {/* Optional runtime alerts (throttling / faulted / DDoS) */}
                      {(diag.ddosActive ||
                        diag.throttledOrOverloaded ||
                        diag.faultedInferenceServersCount > 0) && (
                        <div className="flex flex-wrap gap-1.5">
                          {diag.faultedInferenceServersCount > 0 && (
                            <span className="inline-flex items-center gap-1 rounded border border-dc-danger/40 bg-dc-danger/10 px-2 py-0.5 text-[10px] font-medium text-dc-danger">
                              <Server className="h-3 w-3" />
                              {diag.faultedInferenceServersCount} {t('health.faulted', undefined, game.locale)}
                            </span>
                          )}
                          {diag.throttledOrOverloaded && (
                            <span className="inline-flex items-center gap-1 rounded border border-dc-energy/40 bg-dc-energy/10 px-2 py-0.5 text-[10px] font-medium text-dc-energy">
                              <AlertTriangle className="h-3 w-3" />
                              {t('health.throttled', undefined, game.locale)}
                            </span>
                          )}
                          {diag.ddosActive && (
                            <span className="inline-flex items-center gap-1 rounded border border-dc-danger/40 bg-dc-danger/10 px-2 py-0.5 text-[10px] font-medium text-dc-danger">
                              <ShieldAlert className="h-3 w-3" />
                              DDoS
                            </span>
                          )}
                        </div>
                      )}

                      {/* Plain-language fix hint */}
                      <div
                        className={`flex items-start gap-2 rounded-lg border px-2.5 py-2 text-[11px] leading-snug ${hintToneClass}`}
                      >
                        <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        <span>{t(diag.primaryFixHintCode, undefined, game.locale)}</span>
                      </div>

                      {/* 1-click Assign Idle Servers button */}
                      {diag.modelExists && (
                        <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                          <span className="text-[10px] text-dc-muted">
                            {idleServers.length > 0
                              ? `${idleServers.length} ${t('workload.idle', undefined, game.locale)}`
                              : t('clients.noIdleServers', undefined, game.locale)}
                          </span>
                          <button
                            type="button"
                            disabled={idleServers.length === 0}
                            onClick={() => handleAssignIdleServers(contract.assignedModelId)}
                            className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[11px] font-semibold transition disabled:cursor-not-allowed disabled:opacity-40 ${
                              !diag.hasInferenceServers || !diag.slaOk
                                ? 'bg-dc-compute text-dc-bg hover:brightness-110'
                                : 'border border-dc-compute/40 bg-dc-compute/15 text-dc-compute hover:bg-dc-compute/25'
                            }`}
                          >
                            <Cpu className="h-3.5 w-3.5" />
                            <span>
                              {t('clients.assignIdleServers', undefined, game.locale)}
                              {idleServers.length > 0 ? ` (${idleServers.length})` : ''}
                            </span>
                          </button>
                        </div>
                      )}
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
