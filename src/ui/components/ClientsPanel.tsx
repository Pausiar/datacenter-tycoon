import { useMemo, useState } from 'react';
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
  Wifi,
  XCircle,
} from 'lucide-react';
import { API_PRICING_TIERS, getFacilityDefById } from '@/data';
import {
  formatCurrencyEUR,
  formatNumber,
  formatPercent,
  formatTflops,
  formatVramGb,
  t,
} from '@/i18n';
import { evaluateContractHealth } from '@/sim';
import { getModelInferenceVramGb } from '@/sim/availability';
import { SIM_CONSTANTS } from '@/sim/contracts';
import type {
  AIModelProject,
  ApiPriceTier,
  FacilityId,
  GameState,
  ServerInstance,
} from '@/sim/types';
import { useGameStore } from '../store/GameStoreContext';
import { getServerEffectiveGpuCount } from '../utils/simHelpers';
import { ModalShell } from './ModalShell';
import { StatBar } from './StatBar';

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

function serverAssignments(server: ServerInstance): ServerInstance['inferenceAssignments'] {
  return server.inferenceAssignments ?? [];
}

function serverServesModel(server: ServerInstance, modelId: string): boolean {
  if (server.status === 'faulted') return false;
  if (serverAssignments(server).some((a) => a.modelId === modelId)) return true;
  return server.workload === 'inference' && server.assignedProjectId === modelId;
}

function usedInferenceVramGb(server: ServerInstance): number {
  const assignments = serverAssignments(server);
  if (assignments.length > 0) {
    return assignments.reduce((sum, a) => sum + a.vramGb, 0);
  }
  if (server.workload === 'inference') return server.stats.vramGb;
  return 0;
}

function freeInferenceVramGb(server: ServerInstance): number {
  return Math.max(0, server.stats.vramGb - usedInferenceVramGb(server));
}

function modelFleetStats(game: GameState, model: AIModelProject) {
  const servers = game.servers.filter((s) => serverServesModel(s, model.id));
  let vramSlices = 0;
  let assignedVramGb = 0;
  let assignedTflops = 0;
  for (const server of servers) {
    const assignment = serverAssignments(server).find((a) => a.modelId === model.id);
    if (assignment) {
      vramSlices += 1;
      assignedVramGb += assignment.vramGb;
      assignedTflops += server.stats.computeTflops * (assignment.weightPct / 100);
    } else {
      vramSlices += 1;
      assignedVramGb += server.stats.vramGb;
      assignedTflops += server.stats.computeTflops;
    }
  }
  const contractDemand = game.activeContracts
    .filter((c) => c.assignedModelId === model.id)
    .reduce((sum, c) => sum + c.demandUnits, 0);
  const organicDemand = Math.max(0, model.inferenceDemandUnits - contractDemand);
  return {
    servers,
    serverCount: servers.length,
    vramSlices,
    assignedVramGb,
    assignedTflops,
    organicDemand,
    contractDemand,
  };
}

function equalWeightAssignments(
  modelIds: string[],
): Array<{ modelId: string; weightPct: number }> {
  if (modelIds.length === 0) return [];
  const base = Math.floor(100 / modelIds.length);
  return modelIds.map((modelId, idx) => ({
    modelId,
    weightPct: idx === modelIds.length - 1 ? 100 - base * (modelIds.length - 1) : base,
  }));
}

export function ClientsPanel() {
  const game = useGameStore((s) => s.game);
  const closeModal = useGameStore((s) => s.closeModal);
  const dispatchAction = useGameStore((s) => s.dispatchAction);

  const publishedModels = game.models.filter((m) => m.status === 'published');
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

  const [idleTargetModelId, setIdleTargetModelId] = useState<string>(
    publishedModels[0]?.id ?? '',
  );
  const [selectedIdleIds, setSelectedIdleIds] = useState<string[]>([]);
  const [offerModelByOfferId, setOfferModelByOfferId] = useState<Record<string, string>>({});
  const [contractIdleModelById, setContractIdleModelById] = useState<Record<string, string>>({});
  const [slicePickerModelId, setSlicePickerModelId] = useState<string | null>(null);
  const [sliceServerIds, setSliceServerIds] = useState<string[]>([]);

  const resolvedIdleTargetId =
    publishedModels.find((m) => m.id === idleTargetModelId)?.id ?? publishedModels[0]?.id ?? '';

  const fiberFacilities = useMemo(() => {
    return (Object.keys(game.facilities) as FacilityId[])
      .map((id) => game.facilities[id])
      .filter((facility) => facility.unlocked)
      .map((facility) => {
        const def = getFacilityDefById(facility.id);
        const utilization = facility.telemetry.fiberUtilizationPct ?? 0;
        const throttled = facility.telemetry.fiberThrottled === true;
        return {
          id: facility.id,
          name: t(def.nameKey, undefined, game.locale),
          connectivityGbps: def.connectivityGbps,
          utilization,
          throttled,
        };
      });
  }, [game.facilities, game.locale]);

  const assignIdleServersToModel = (serverIds: string[], modelId: string) => {
    const ids = serverIds.filter((id) => {
      const server = game.servers.find((s) => s.id === id);
      return Boolean(server && server.workload === 'idle' && server.status !== 'faulted');
    });
    if (ids.length === 0 || !modelId) return;
    const batched = dispatchAction({
      type: 'BATCH_SET_SERVER_WORKLOAD',
      serverIds: ids,
      workload: 'inference',
      projectId: modelId,
    });
    if (!batched) {
      for (const serverId of ids) {
        dispatchAction({
          type: 'ASSIGN_SERVER_WORKLOAD',
          serverId,
          workload: 'inference',
          projectId: modelId,
        });
      }
    }
  };

  const addModelSliceToServers = (serverIds: string[], modelId: string) => {
    const model = publishedModels.find((m) => m.id === modelId);
    if (!model) return;
    const requiredVram = getModelInferenceVramGb(game, model.size);
    for (const serverId of serverIds) {
      const server = game.servers.find((s) => s.id === serverId);
      if (!server || server.status === 'faulted') continue;
      if (server.workload === 'training') continue;
      if (serverServesModel(server, modelId)) continue;

      if (server.workload === 'idle') {
        assignIdleServersToModel([server.id], modelId);
        continue;
      }

      if (freeInferenceVramGb(server) < requiredVram) continue;

      const existingIds = [
        ...serverAssignments(server).map((a) => a.modelId),
        ...(server.assignedProjectId && serverAssignments(server).length === 0
          ? [server.assignedProjectId]
          : []),
      ];
      const nextIds = Array.from(new Set([...existingIds, modelId]));
      const assignments = equalWeightAssignments(nextIds);
      const ok = dispatchAction({
        type: 'SET_SERVER_INFERENCE_ASSIGNMENTS',
        serverId: server.id,
        assignments,
      });
      if (!ok && existingIds.length === 0) {
        dispatchAction({
          type: 'ASSIGN_SERVER_WORKLOAD',
          serverId: server.id,
          workload: 'inference',
          projectId: modelId,
        });
      }
    }
  };

  const toggleIdleSelection = (serverId: string) => {
    setSelectedIdleIds((prev) =>
      prev.includes(serverId) ? prev.filter((id) => id !== serverId) : [...prev, serverId],
    );
  };

  const sliceCandidates = (modelId: string) => {
    const model = publishedModels.find((m) => m.id === modelId);
    if (!model) return [];
    const requiredVram = getModelInferenceVramGb(game, model.size);
    return game.servers.filter((server) => {
      if (server.status === 'faulted' || server.workload === 'training') return false;
      if (serverServesModel(server, modelId)) return false;
      if (server.workload === 'idle') return true;
      return server.workload === 'inference' && freeInferenceVramGb(server) >= requiredVram;
    });
  };

  return (
    <ModalShell
      title={t('clients.title', undefined, game.locale)}
      subtitle={`${t('clients.reputation', undefined, game.locale)}: ${Math.round(game.reputation)}/100`}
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

          {fiberFacilities.some((f) => f.throttled || f.utilization >= 80) && (
            <div className="space-y-1.5">
              {fiberFacilities
                .filter((f) => f.throttled || f.utilization >= 80)
                .map((facility) => (
                  <div
                    key={facility.id}
                    className="flex items-start gap-2 rounded-xl border border-dc-energy/45 bg-dc-energy/10 px-3 py-2 text-[11px] text-dc-energy"
                  >
                    <Wifi className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    <div>
                      <p>
                        {t(
                          'clients.fiberWarning',
                          {
                            facility: facility.name,
                            pct: Math.round(facility.utilization),
                          },
                          game.locale,
                        )}
                      </p>
                      <p className="mt-0.5 text-[10px] text-dc-muted">
                        {t('hint.fiberCeiling', undefined, game.locale)} · {facility.connectivityGbps}{' '}
                        Gbps
                      </p>
                    </div>
                  </div>
                ))}
            </div>
          )}

          {publishedModels.length > 0 && (
            <div className="rounded-xl border border-dc-border bg-dc-bg/70 p-4">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <h3 className="flex items-center gap-2 text-xs font-semibold text-dc-text">
                  <Activity className="h-4 w-4 text-dc-compute" />
                  <span>{t('inference.dashboardTitle', undefined, game.locale)}</span>
                </h3>
                <span className="font-mono text-[10px] text-dc-muted">
                  {t('clients.apiPricingTitle', undefined, game.locale)}
                </span>
              </div>

              <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
                {publishedModels.map((model) => {
                  const fleet = modelFleetStats(game, model);
                  const slaPct = model.slaRatio * 100;
                  const demandPct =
                    model.inferenceDemandUnits > 0
                      ? Math.min(
                          100,
                          (model.inferenceCapacityUnits / model.inferenceDemandUnits) * 100,
                        )
                      : 100;
                  const specialtyPeers = publishedModels.filter(
                    (m) => m.specialty === model.specialty,
                  ).length;
                  const pickerOpen = slicePickerModelId === model.id;
                  const candidates = pickerOpen ? sliceCandidates(model.id) : [];

                  return (
                    <div
                      key={model.id}
                      className="flex flex-col gap-3 rounded-xl border border-dc-border bg-dc-surface/70 p-3.5"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <h4 className="truncate text-sm font-semibold text-dc-text">
                              {model.name}
                            </h4>
                            <span className="rounded bg-dc-ai/20 px-1.5 py-0.5 font-mono text-[10px] text-dc-ai">
                              {model.size}
                            </span>
                            <span className="rounded border border-dc-border bg-dc-bg px-1.5 py-0.5 text-[10px] text-dc-muted">
                              {t(`ai.specialty.${model.specialty}`, undefined, game.locale)}
                            </span>
                          </div>
                          <p className="mt-1 font-mono text-[10px] text-dc-muted">
                            {t('clients.organicDemand', undefined, game.locale)}:{' '}
                            {formatNumber(fleet.organicDemand, game.locale, 0)} u
                            {specialtyPeers > 1 ? ` · ${specialtyPeers}` : ''}
                          </p>
                        </div>
                        <div className="text-right">
                          <div className="font-mono text-sm font-bold text-dc-money">
                            {formatCurrencyEUR(model.organicDailyRevenueEur, game.locale)}
                            {t('common.perDay', undefined, game.locale)}
                          </div>
                          <div
                            className={`font-mono text-[10px] ${
                              slaPct >= slaThresholdPct ? 'text-dc-money' : 'text-dc-energy'
                            }`}
                          >
                            {t('clients.liveSla', undefined, game.locale)}{' '}
                            {formatPercent(slaPct, game.locale, 1)}
                          </div>
                        </div>
                      </div>

                      <StatBar
                        label={t('clients.capacityVsDemand', undefined, game.locale)}
                        valueText={t(
                          'clients.breakdown.capacityVsDemand',
                          {
                            cap: formatNumber(model.inferenceCapacityUnits, game.locale, 0),
                            demand: formatNumber(model.inferenceDemandUnits, game.locale, 0),
                          },
                          game.locale,
                        )}
                        percent={demandPct}
                        colorClass={demandPct >= slaThresholdPct ? 'bg-dc-money' : 'bg-dc-energy'}
                        heightClass="h-1.5"
                      />

                      <div className="grid grid-cols-3 gap-2 font-mono text-[10px]">
                        <div className="rounded-lg border border-dc-border/70 bg-dc-bg/60 px-2 py-1.5">
                          <span className="block text-[9px] uppercase text-dc-muted">
                            {t('inference.assignedServers', { count: fleet.serverCount }, game.locale)}
                          </span>
                          <span className="text-dc-text">{fleet.serverCount}</span>
                        </div>
                        <div className="rounded-lg border border-dc-border/70 bg-dc-bg/60 px-2 py-1.5">
                          <span className="block text-[9px] uppercase text-dc-muted">
                            {t('inference.vramSlices', { count: fleet.vramSlices }, game.locale)}
                          </span>
                          <span className="text-dc-text">
                            {formatVramGb(fleet.assignedVramGb, game.locale)}
                          </span>
                        </div>
                        <div className="rounded-lg border border-dc-border/70 bg-dc-bg/60 px-2 py-1.5">
                          <span className="block text-[9px] uppercase text-dc-muted">TFLOPS</span>
                          <span className="text-dc-compute">
                            {formatTflops(fleet.assignedTflops, game.locale)}
                          </span>
                        </div>
                      </div>

                      <div className="grid grid-cols-3 gap-1.5">
                        {API_PRICING_TIERS.map((tier) => {
                          const selected = model.priceTier === tier.id;
                          return (
                            <button
                              key={tier.id}
                              type="button"
                              onClick={() =>
                                dispatchAction({
                                  type: 'SET_MODEL_PRICE_TIER',
                                  modelId: model.id,
                                  priceTier: tier.id as ApiPriceTier,
                                })
                              }
                              className={`rounded-lg border px-2 py-1.5 text-left transition ${
                                selected
                                  ? 'border-dc-money bg-dc-money/15 text-dc-text'
                                  : 'border-dc-border bg-dc-bg text-dc-muted hover:text-dc-text'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-1">
                                <span className="text-[10px] font-semibold text-dc-text">
                                  {t(tier.nameKey, undefined, game.locale)}
                                </span>
                                {selected && <CheckCircle2 className="h-3 w-3 text-dc-money" />}
                              </div>
                              <div className="mt-0.5 font-mono text-[10px] text-dc-money">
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
                            </button>
                          );
                        })}
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-dc-border/60 pt-2">
                        <span className="font-mono text-[10px] text-dc-muted">
                          {t(
                            'ai.inferenceVram',
                            { vram: getModelInferenceVramGb(game, model.size) },
                            game.locale,
                          )}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setSlicePickerModelId(pickerOpen ? null : model.id);
                            setSliceServerIds([]);
                          }}
                          className="rounded-lg border border-dc-compute/40 bg-dc-compute/15 px-2.5 py-1 text-[11px] font-semibold text-dc-compute hover:bg-dc-compute/25"
                        >
                          {t('inference.addModel', undefined, game.locale)}
                        </button>
                      </div>

                      {pickerOpen && (
                        <div className="space-y-2 rounded-lg border border-dc-border/70 bg-dc-bg/50 p-2.5">
                          {candidates.length === 0 ? (
                            <p className="text-[11px] text-dc-muted">
                              {t('clients.noIdleServers', undefined, game.locale)}
                            </p>
                          ) : (
                            <div className="grid max-h-32 grid-cols-1 gap-1 overflow-y-auto sm:grid-cols-2">
                              {candidates.map((server) => {
                                const checked = sliceServerIds.includes(server.id);
                                return (
                                  <label
                                    key={server.id}
                                    className={`flex cursor-pointer items-center justify-between gap-2 rounded-md border px-2 py-1.5 text-[11px] ${
                                      checked
                                        ? 'border-dc-compute bg-dc-compute/15 text-dc-text'
                                        : 'border-dc-border bg-dc-surface text-dc-muted'
                                    }`}
                                  >
                                    <span className="flex min-w-0 items-center gap-1.5">
                                      <input
                                        type="checkbox"
                                        checked={checked}
                                        onChange={() =>
                                          setSliceServerIds((prev) =>
                                            prev.includes(server.id)
                                              ? prev.filter((id) => id !== server.id)
                                              : [...prev, server.id],
                                          )
                                        }
                                        className="accent-dc-compute"
                                      />
                                      <span className="truncate">{server.name}</span>
                                    </span>
                                    <span className="shrink-0 font-mono text-[10px]">
                                      {t(`workload.${server.workload}`, undefined, game.locale)} ·{' '}
                                      {t(
                                        'inference.freeVram',
                                        {
                                          vram: Math.round(freeInferenceVramGb(server)),
                                        },
                                        game.locale,
                                      )}
                                    </span>
                                  </label>
                                );
                              })}
                            </div>
                          )}
                          <button
                            type="button"
                            disabled={sliceServerIds.length === 0}
                            onClick={() => {
                              addModelSliceToServers(sliceServerIds, model.id);
                              setSliceServerIds([]);
                              setSlicePickerModelId(null);
                            }}
                            className="w-full rounded-lg bg-dc-compute px-2.5 py-1.5 text-[11px] font-semibold text-dc-bg hover:brightness-110 disabled:opacity-40"
                          >
                            {t('inference.addToInference', undefined, game.locale)}
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              <div className="mt-4 space-y-2 rounded-lg border border-dc-border/70 bg-dc-bg/50 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold text-dc-text">
                    {t('inference.assignIdle', undefined, game.locale)}
                  </span>
                  <label className="flex items-center gap-2 text-[11px] text-dc-muted">
                    <span>{t('inference.selectModel', undefined, game.locale)}</span>
                    <select
                      value={resolvedIdleTargetId}
                      onChange={(e) => setIdleTargetModelId(e.target.value)}
                      className="rounded-lg border border-dc-border bg-dc-surface px-2 py-1 text-[11px] text-dc-text"
                    >
                      {publishedModels.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.name} ({m.size})
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                {idleServers.length === 0 ? (
                  <p className="text-[11px] text-dc-muted">
                    {t('clients.noIdleServers', undefined, game.locale)}
                  </p>
                ) : (
                  <div className="grid max-h-28 grid-cols-1 gap-1 overflow-y-auto sm:grid-cols-2 lg:grid-cols-3">
                    {idleServers.map((server) => {
                      const checked =
                        selectedIdleIds.length === 0 || selectedIdleIds.includes(server.id);
                      return (
                        <label
                          key={server.id}
                          className="flex cursor-pointer items-center justify-between gap-2 rounded-md border border-dc-border bg-dc-surface px-2 py-1.5 text-[11px] text-dc-text"
                        >
                          <span className="flex min-w-0 items-center gap-1.5">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => {
                                if (selectedIdleIds.length === 0) {
                                  setSelectedIdleIds(
                                    idleServers
                                      .map((s) => s.id)
                                      .filter((id) => id !== server.id),
                                  );
                                } else {
                                  toggleIdleSelection(server.id);
                                }
                              }}
                              className="accent-dc-compute"
                            />
                            <span className="truncate">{server.name}</span>
                          </span>
                          <span className="font-mono text-[10px] text-dc-muted">
                            {formatVramGb(server.stats.vramGb, game.locale)}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                )}
                <button
                  type="button"
                  disabled={idleServers.length === 0 || !resolvedIdleTargetId}
                  onClick={() => {
                    const ids =
                      selectedIdleIds.length > 0
                        ? selectedIdleIds
                        : idleServers.map((s) => s.id);
                    assignIdleServersToModel(ids, resolvedIdleTargetId);
                    setSelectedIdleIds([]);
                  }}
                  className="flex items-center gap-1.5 rounded-lg bg-dc-compute px-3 py-1.5 text-[11px] font-semibold text-dc-bg hover:brightness-110 disabled:opacity-40"
                >
                  <Cpu className="h-3.5 w-3.5" />
                  <span>
                    {t('clients.assignIdleServers', undefined, game.locale)}
                    {idleServers.length > 0 ? ` (${idleServers.length})` : ''}
                  </span>
                </button>
              </div>
            </div>
          )}

          {publishedModels.length > 0 && (
            <div>
              <h3 className="mb-2.5 flex items-center gap-2 text-xs font-semibold text-dc-text">
                <FileSignature className="h-4 w-4 text-dc-energy" />
                <span>{t('clients.availableContracts', undefined, game.locale)}</span>
              </h3>
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {game.availableOffers.map((offer) => {
                  const compatibleModels = publishedModels.filter(
                    (m) =>
                      m.specialty === offer.requiredSpecialty &&
                      (m.finalQuality?.overall ?? m.estimatedQuality.overall) >= offer.minQuality,
                  );
                  const storedId = offerModelByOfferId[offer.offerId];
                  const selectedId =
                    storedId && compatibleModels.some((m) => m.id === storedId)
                      ? storedId
                      : compatibleModels.length === 1
                        ? compatibleModels[0].id
                        : '';
                  const candidateModel =
                    compatibleModels.find((m) => m.id === selectedId) ?? null;
                  const meetsReq = Boolean(candidateModel);
                  const candidateInfCount = candidateModel
                    ? game.servers.filter((s) => serverServesModel(s, candidateModel.id)).length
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
                        {compatibleModels.length > 0 && (
                          <label className="mt-2.5 block text-[10px] text-dc-muted">
                            <span className="mb-1 block uppercase">
                              {t('clients.pickModel', undefined, game.locale)}
                            </span>
                            <select
                              value={selectedId}
                              onChange={(e) =>
                                setOfferModelByOfferId((prev) => ({
                                  ...prev,
                                  [offer.offerId]: e.target.value,
                                }))
                              }
                              className="w-full rounded-lg border border-dc-border bg-dc-surface px-2 py-1.5 text-[11px] text-dc-text"
                            >
                              {compatibleModels.length !== 1 && (
                                <option value="">
                                  {t('inference.selectModel', undefined, game.locale)}
                                </option>
                              )}
                              {compatibleModels.map((m) => (
                                <option key={m.id} value={m.id}>
                                  {m.name} ({m.size} · Q
                                  {m.finalQuality?.overall ?? m.estimatedQuality.overall})
                                </option>
                              ))}
                            </select>
                          </label>
                        )}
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
                  const diag = evaluateContractHealth(game, contract);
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

                  const idleTargetId =
                    contractIdleModelById[contract.id] ?? contract.assignedModelId;

                  return (
                    <div
                      key={contract.id}
                      className={`flex flex-col gap-3 rounded-xl border p-4 ${cardToneClass}`}
                    >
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

                      <div
                        className={`flex items-start gap-2 rounded-lg border px-2.5 py-2 text-[11px] leading-snug ${hintToneClass}`}
                      >
                        <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        <span>{t(diag.primaryFixHintCode, undefined, game.locale)}</span>
                      </div>

                      {diag.modelExists && (
                        <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                          <div className="flex min-w-0 flex-wrap items-center gap-2">
                            <span className="text-[10px] text-dc-muted">
                              {idleServers.length > 0
                                ? `${idleServers.length} ${t('workload.idle', undefined, game.locale)}`
                                : t('clients.noIdleServers', undefined, game.locale)}
                            </span>
                            <select
                              aria-label={t('inference.selectModel', undefined, game.locale)}
                              value={
                                publishedModels.some((m) => m.id === idleTargetId)
                                  ? idleTargetId
                                  : contract.assignedModelId
                              }
                              onChange={(e) =>
                                setContractIdleModelById((prev) => ({
                                  ...prev,
                                  [contract.id]: e.target.value,
                                }))
                              }
                              className="rounded-lg border border-dc-border bg-dc-surface px-2 py-1 text-[11px] text-dc-text"
                            >
                              {publishedModels.map((m) => (
                                <option key={m.id} value={m.id}>
                                  {m.name} ({m.size})
                                </option>
                              ))}
                            </select>
                          </div>
                          <button
                            type="button"
                            disabled={idleServers.length === 0}
                            onClick={() =>
                              assignIdleServersToModel(
                                idleServers.map((s) => s.id),
                                publishedModels.some((m) => m.id === idleTargetId)
                                  ? idleTargetId
                                  : contract.assignedModelId,
                              )
                            }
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
