import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BrainCircuit,
  CheckCircle2,
  Cpu,
  Play,
  Plus,
  Rocket,
  Terminal,
  Trash2,
} from 'lucide-react';
import { API_PRICING_TIERS, DATASETS, MODEL_SIZE_CONFIGS, getDatasetById, getModelSizeConfig } from '@/data';
import {
  formatCurrencyEUR,
  formatDurationFromTicks,
  formatGameTime,
  formatPercent,
  formatVramGb,
  t,
} from '@/i18n';
import { evaluateServerSoftWarnings } from '@/sim/compatibility';
import {
  buildSyntheticDatasetDef,
  isSyntheticDatasetId,
} from '@/sim/research';
import type {
  AIModelSize,
  AISpecialty,
  AITrainingPhase,
  ApiPriceTier,
  DatasetDefinition,
  GameState,
  QualityBreakdown,
  ServerInstance,
} from '@/sim/types';
import { useGameEngines, useGameStore } from '../store/GameStoreContext';
import { tr } from '../utils/i18nHelper';
import {
  estimateModelQualityPreview,
  getServerEffectiveGpuCount,
  getTrainingEtaTicksPreview,
} from '../utils/simHelpers';
import { ModalShell } from './ModalShell';
import { StatBar } from './StatBar';

const PHASES: AITrainingPhase[] = [
  'pretraining',
  'finetuning',
  'evaluation',
  'optimization',
  'publication',
];

function idleNonFaultedIds(servers: ServerInstance[]): string[] {
  return servers
    .filter((s) => s.workload === 'idle' && s.status !== 'faulted')
    .map((s) => s.id);
}

function specialtyFromSyntheticId(id: string): AISpecialty {
  if (id.includes('coding')) return 'coding';
  if (id.includes('conversational')) return 'conversational';
  return 'reasoning';
}

function resolveDatasetDef(game: GameState, datasetId: string): DatasetDefinition | undefined {
  const fromState = (
    game as GameState & { syntheticDatasets?: DatasetDefinition[] }
  ).syntheticDatasets?.find((d) => d.id === datasetId);
  if (fromState) return fromState;
  const staticDef = getDatasetById(datasetId);
  if (staticDef) return staticDef;
  if (isSyntheticDatasetId(datasetId)) {
    return buildSyntheticDatasetDef(datasetId, specialtyFromSyntheticId(datasetId));
  }
  return undefined;
}

function listOwnedSyntheticDatasets(game: GameState): DatasetDefinition[] {
  const fromState = (game as GameState & { syntheticDatasets?: DatasetDefinition[] })
    .syntheticDatasets;
  if (fromState && fromState.length > 0) {
    return fromState;
  }
  return game.ownedDatasetIds
    .filter((id) => isSyntheticDatasetId(id) && !getDatasetById(id))
    .map((id) => buildSyntheticDatasetDef(id, specialtyFromSyntheticId(id)));
}

function estimateQualityForDataset(
  size: AIModelSize,
  specialty: AISpecialty,
  dataset: DatasetDefinition | undefined,
): QualityBreakdown {
  if (!dataset || getDatasetById(dataset.id)) {
    return estimateModelQualityPreview(size, specialty, dataset?.id ?? 'dataset_web_public');
  }
  const cfg = getModelSizeConfig(size);
  const bonus =
    dataset.specialtyBonus === specialty || dataset.specialtyBonus === 'general'
      ? dataset.specialtyBonusPoints
      : 0;
  const overall = Math.max(
    25,
    Math.min(
      96,
      Math.round(
        cfg.archBaseQuality + 14 * Math.log2(1 + dataset.sizeTb) * (dataset.quality / 100) + bonus,
      ),
    ),
  );
  const reasoningBias = specialty === 'reasoning' ? 6 : specialty === 'coding' ? 2 : -1;
  const codingBias = specialty === 'coding' ? 7 : specialty === 'reasoning' ? 2 : -2;
  const knowledgeBias = specialty === 'conversational' ? 5 : 1;
  const efficiencyBias =
    size === '1B' ? 12 : size === '3B' ? 6 : size === '7B' ? 0 : size === '70B' ? -8 : size === '120B' ? -10 : -5;
  const clamp = (value: number) => Math.max(20, Math.min(99, value));
  return {
    overall,
    reasoning: clamp(overall + reasoningBias),
    coding: clamp(overall + codingBias),
    knowledge: clamp(overall + knowledgeBias),
    efficiency: clamp(overall + efficiencyBias),
  };
}

function collectSoftBottleneckKeys(
  servers: ServerInstance[],
  dataset: DatasetDefinition | undefined,
): string[] {
  const keys = new Set<string>();
  if (servers.length > 1) {
    const minNic = Math.min(...servers.map((s) => s.stats.networkGbps));
    if (minNic < 10 || (minNic < 100 && servers.length > 3) || minNic < 1) {
      keys.add('hint.lowNicForMultiNode');
    }
  }
  const totalStorageTb = servers.reduce((sum, s) => sum + s.stats.storageTb, 0);
  if (dataset && servers.length > 0 && totalStorageTb < dataset.sizeTb * 1.5) {
    keys.add('hint.nvmeStaging');
  }
  if (servers.some((s) => s.stats.vramGb > 0 && s.stats.ramGb < s.stats.vramGb * 0.5)) {
    keys.add('hint.hostRam');
    keys.add('hint.ramBelowHalfVram');
  }
  for (const server of servers) {
    for (const warning of evaluateServerSoftWarnings(server.spec, server.stats)) {
      if (warning.code === 'ramBelowHalfVram') keys.add('hint.ramBelowHalfVram');
      if (warning.code === 'lowNicForMultiNode') keys.add('hint.lowNicForMultiNode');
    }
  }
  return Array.from(keys);
}

function serverWorkloadBadge(
  server: ServerInstance,
  game: GameState,
): string {
  if (server.status === 'faulted') return t('health.faulted', undefined, game.locale);
  if (server.workload === 'idle') return t('workload.idle', undefined, game.locale);
  const model = game.models.find((m) => m.id === server.assignedProjectId);
  const workload = t(`workload.${server.workload}`, undefined, game.locale);
  return model ? `${workload} · ${model.name}` : workload;
}

export function AIProjectsPanel() {
  const game = useGameStore((s) => s.game);
  const closeModal = useGameStore((s) => s.closeModal);
  const dispatchAction = useGameStore((s) => s.dispatchAction);
  const selectedModelId = useGameStore((s) => s.selectedModelId);
  const setSelectedModelId = useGameStore((s) => s.setSelectedModelId);
  const engines = useGameEngines();

  const [creating, setCreating] = useState(game.models.length === 0);
  const [modelName, setModelName] = useState(() => `JAMBO-${game.nextIds.model}`);
  const [size, setSize] = useState<AIModelSize>('1B');
  const [specialty, setSpecialty] = useState<AISpecialty>('conversational');
  const [datasetId, setDatasetId] = useState<string>(
    game.ownedDatasetIds[game.ownedDatasetIds.length - 1] ?? 'dataset_web_public',
  );
  const [selectedServerIds, setSelectedServerIds] = useState<string[]>(() =>
    idleNonFaultedIds(game.servers),
  );
  const [publishTier, setPublishTier] = useState<ApiPriceTier>('standard');
  const [confirmDiscardId, setConfirmDiscardId] = useState<string | null>(null);
  const [inferencePickerOpen, setInferencePickerOpen] = useState(false);
  const [inferenceServerIds, setInferenceServerIds] = useState<string[]>([]);
  const logContainerRef = useRef<HTMLDivElement | null>(null);
  const autoFollowRef = useRef<boolean>(true);
  const prevModelIdRef = useRef<string | null>(null);

  const selectedModel =
    game.models.find((m) => m.id === selectedModelId) ?? game.models[0] ?? null;

  const getBlockingContract = (modelId: string) =>
    game.activeContracts.find((c) => c.assignedModelId === modelId) ?? null;

  const handleDiscardModel = (modelId: string) => {
    const ok = dispatchAction({ type: 'DISCARD_MODEL', modelId });
    if (ok) {
      setConfirmDiscardId(null);
      if (selectedModel?.id === modelId) {
        const nextModel = game.models.find((m) => m.id !== modelId);
        setSelectedModelId(nextModel?.id ?? null);
      }
    }
  };

  useLayoutEffect(() => {
    const el = logContainerRef.current;
    if (!el || !selectedModel) return;
    const modelChanged = prevModelIdRef.current !== selectedModel.id;
    prevModelIdRef.current = selectedModel.id;
    if (modelChanged) {
      autoFollowRef.current = true;
    }
    if (autoFollowRef.current) {
      if (typeof el.scrollTo === 'function') {
        el.scrollTo({ top: el.scrollHeight, behavior: 'auto' });
      } else {
        el.scrollTop = el.scrollHeight;
      }
    }
  }, [selectedModel?.id, selectedModel?.logs.length]);

  const handleLogScroll = () => {
    const el = logContainerRef.current;
    if (!el) return;
    autoFollowRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24;
  };

  const sizeCfg = getModelSizeConfig(size);
  const selectedDataset = resolveDatasetDef(game, datasetId);
  const syntheticDatasets = listOwnedSyntheticDatasets(game);
  const selectedTrainingServers = useMemo(
    () =>
      game.servers.filter((s) => selectedServerIds.includes(s.id) && s.status !== 'faulted'),
    [game.servers, selectedServerIds],
  );
  const bottleneckKeys = useMemo(
    () => collectSoftBottleneckKeys(selectedTrainingServers, selectedDataset),
    [selectedTrainingServers, selectedDataset],
  );

  const previewQuality = useMemo(() => {
    if (selectedDataset?.isSynthetic) {
      return estimateQualityForDataset(size, specialty, selectedDataset);
    }
    return (
      engines.training?.estimateModelQuality?.(size, specialty, datasetId) ??
      estimateModelQualityPreview(size, specialty, datasetId)
    );
  }, [engines.training, size, specialty, datasetId, selectedDataset]);

  const assignedVram = useMemo(() => {
    return game.servers
      .filter((s) => selectedServerIds.includes(s.id) && s.status !== 'faulted')
      .reduce((sum, s) => sum + s.stats.vramGb, 0);
  }, [game.servers, selectedServerIds]);

  const assignedGpus = useMemo(() => {
    return game.servers
      .filter((s) => selectedServerIds.includes(s.id) && s.status !== 'faulted')
      .reduce((sum, s) => sum + getServerEffectiveGpuCount(s), 0);
  }, [game.servers, selectedServerIds]);

  const canStart =
    game.ownedDatasetIds.includes(datasetId) &&
    selectedServerIds.length > 0 &&
    assignedVram >= sizeCfg.minVramGb &&
    game.economy.balanceEur >= sizeCfg.setupCostEur;

  const toggleServer = (id: string) => {
    setSelectedServerIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  const handleStartTraining = () => {
    if (!canStart) return;
    const ok = dispatchAction({
      type: 'START_TRAINING',
      name: modelName.trim() || `JAMBO-${game.nextIds.model}`,
      size,
      specialty,
      datasetId,
      serverIds: selectedServerIds,
    });
    if (ok) {
      setCreating(false);
      setModelName(`JAMBO-${game.nextIds.model + 1}`);
      setSelectedServerIds(
        idleNonFaultedIds(game.servers).filter((id) => !selectedServerIds.includes(id)),
      );
    }
  };

  const assignIdleServersToPublished = (modelId: string, serverIds: string[]) => {
    const ids = serverIds.filter((id) => {
      const server = game.servers.find((s) => s.id === id);
      return Boolean(server && server.workload === 'idle' && server.status !== 'faulted');
    });
    if (ids.length === 0) return;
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

  const addServersToInference = (modelId: string, serverIds: string[]) => {
    const idleIds: string[] = [];
    for (const serverId of serverIds) {
      const server = game.servers.find((s) => s.id === serverId);
      if (!server || server.status === 'faulted' || server.workload === 'training') continue;
      if (server.workload === 'idle') {
        idleIds.push(server.id);
        continue;
      }
      if (server.workload !== 'inference') continue;
      const existing = server.inferenceAssignments ?? [];
      if (existing.some((a) => a.modelId === modelId) || server.assignedProjectId === modelId) {
        continue;
      }
      const existingIds = [
        ...existing.map((a) => a.modelId),
        ...(server.assignedProjectId && existing.length === 0 ? [server.assignedProjectId] : []),
      ];
      const nextIds = Array.from(new Set([...existingIds, modelId]));
      const base = Math.floor(100 / nextIds.length);
      const assignments = nextIds.map((id, idx) => ({
        modelId: id,
        weightPct: idx === nextIds.length - 1 ? 100 - base * (nextIds.length - 1) : base,
      }));
      dispatchAction({
        type: 'SET_SERVER_INFERENCE_ASSIGNMENTS',
        serverId: server.id,
        assignments,
      });
    }
    if (idleIds.length > 0) {
      assignIdleServersToPublished(modelId, idleIds);
    }
  };

  const activeQuality = selectedModel?.finalQuality ?? selectedModel?.estimatedQuality ?? previewQuality;
  const activePhaseIdx = selectedModel ? PHASES.indexOf(selectedModel.phase) : 0;

  return (
    <ModalShell
      title={t('ai.title', undefined, game.locale)}
      subtitle={`${game.models.length} ${tr('ai.modelsCount', 'modelos', 'models', undefined, game.locale)}`}
      icon={<BrainCircuit className="h-4 w-4 text-dc-ai" />}
      size="full"
      onClose={closeModal}
      headerActions={
        <button
          type="button"
          onClick={() => setCreating((v) => !v)}
          className="flex items-center gap-1.5 rounded-lg bg-dc-ai px-3 py-1.5 text-xs font-semibold text-white transition hover:brightness-110"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>{t('ai.newModel', undefined, game.locale)}</span>
        </button>
      }
    >
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Left: Model list */}
        <div className="space-y-2 lg:col-span-3">
          {game.models.length === 0 && !creating && (
            <div className="rounded-xl border border-dashed border-dc-border bg-dc-bg/40 p-6 text-center text-xs text-dc-muted">
              {t('trainingWidget.idle', undefined, game.locale)}
            </div>
          )}
          {[...game.models].reverse().map((model) => {
            const active = !creating && selectedModel?.id === model.id;
            const statusColor =
              model.status === 'published'
                ? 'bg-dc-money/20 text-dc-money'
                : model.status === 'ready'
                  ? 'bg-dc-energy/20 text-dc-energy'
                  : 'bg-dc-ai/20 text-dc-ai';
            const blockingContract = getBlockingContract(model.id);
            const canShowDiscard = model.status !== 'training';
            const confirmingRow = confirmDiscardId === model.id;

            return (
              <div
                key={model.id}
                className={`w-full rounded-xl border p-3 transition ${
                  active
                    ? 'border-dc-ai bg-dc-active text-dc-text'
                    : 'border-dc-border bg-dc-bg/70 text-dc-muted hover:border-dc-ai/40 hover:text-dc-text'
                }`}
              >
                <button
                  type="button"
                  onClick={() => {
                    setCreating(false);
                    setSelectedModelId(model.id);
                    setConfirmDiscardId(null);
                  }}
                  className="w-full text-left"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-xs font-semibold text-dc-text">
                      {model.name}
                    </span>
                    <span className="shrink-0 font-mono text-[10px] text-dc-compute">
                      {model.size}
                    </span>
                  </div>
                  <div className="mt-1 flex items-center justify-between gap-2">
                    <span className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${statusColor}`}>
                      {t(`ai.status.${model.status}`, undefined, game.locale)}
                    </span>
                    <span className="font-mono text-[10px] tabular-nums text-dc-muted">
                      {model.status === 'training'
                        ? formatPercent(model.progressPct, game.locale, 0)
                        : `Q ${model.finalQuality?.overall ?? model.estimatedQuality.overall}`}
                    </span>
                  </div>
                  {model.status === 'training' && (
                    <div className="mt-2">
                      <StatBar percent={model.progressPct} colorClass="bg-dc-ai" heightClass="h-1.5" />
                    </div>
                  )}
                </button>

                {canShowDiscard && (
                  <div className="mt-2 border-t border-dc-border/50 pt-2">
                    {blockingContract ? (
                      <div className="flex items-center gap-1 text-[10px] text-dc-energy">
                        <AlertTriangle className="h-3 w-3 shrink-0" />
                        <span className="truncate">
                          {t(
                            'ai.discardBlockedByContract',
                            { client: blockingContract.clientName },
                            game.locale,
                          )}
                        </span>
                      </div>
                    ) : confirmingRow ? (
                      <div className="flex items-center justify-between gap-1.5">
                        <span className="truncate text-[10px] font-medium text-dc-danger">
                          {t('ai.discardConfirm', { name: model.name }, game.locale)}
                        </span>
                        <div className="flex shrink-0 items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setConfirmDiscardId(null)}
                            className="rounded border border-dc-border bg-dc-surface px-1.5 py-0.5 text-[10px] text-dc-muted hover:text-dc-text"
                          >
                            {t('common.cancel', undefined, game.locale)}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDiscardModel(model.id)}
                            className="rounded bg-dc-danger px-1.5 py-0.5 text-[10px] font-semibold text-white hover:brightness-110"
                          >
                            {t('common.confirm', undefined, game.locale)}
                          </button>
                        </div>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDiscardId(model.id)}
                        className="flex w-full items-center justify-center gap-1 rounded-md border border-dc-danger/35 bg-dc-danger/10 px-2 py-1 text-[10px] font-medium text-dc-danger transition hover:bg-dc-danger/20"
                      >
                        <Trash2 className="h-3 w-3" />
                        <span>{t('ai.discardModel', undefined, game.locale)}</span>
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Main right area */}
        <div className="lg:col-span-9">
          {creating || !selectedModel ? (
            <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
              <div className="space-y-4 rounded-xl border border-dc-border bg-dc-bg/70 p-4 xl:col-span-7">
                <h3 className="text-sm font-semibold text-dc-text">
                  {t('ai.newModel', undefined, game.locale)}
                </h3>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <label className="block text-xs text-dc-muted">
                    <span className="mb-1 block">{t('ai.modelName', undefined, game.locale)}</span>
                    <input
                      type="text"
                      value={modelName}
                      onChange={(e) => setModelName(e.target.value)}
                      className="w-full rounded-lg border border-dc-border bg-dc-surface px-3 py-2 text-xs text-dc-text outline-none focus:border-dc-ai"
                    />
                  </label>
                  <label className="block text-xs text-dc-muted">
                    <span className="mb-1 block">{t('ai.specialty', undefined, game.locale)}</span>
                    <select
                      value={specialty}
                      onChange={(e) => setSpecialty(e.target.value as AISpecialty)}
                      className="w-full rounded-lg border border-dc-border bg-dc-surface px-3 py-2 text-xs text-dc-text outline-none focus:border-dc-ai"
                    >
                      <option value="conversational">{t('ai.specialty.conversational', undefined, game.locale)}</option>
                      <option value="coding">{t('ai.specialty.coding', undefined, game.locale)}</option>
                      <option value="reasoning">{t('ai.specialty.reasoning', undefined, game.locale)}</option>
                    </select>
                  </label>
                </div>

                {/* Model size cards */}
                <div>
                  <span className="mb-1.5 block text-xs text-dc-muted">
                    {t('ai.size', undefined, game.locale)}
                  </span>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
                    {MODEL_SIZE_CONFIGS.map((cfg) => {
                      const active = size === cfg.size;
                      const locked = Boolean(
                        cfg.requiresResearchId &&
                          !game.research.unlockedNodeIds.includes(cfg.requiresResearchId),
                      );
                      return (
                        <button
                          key={cfg.size}
                          type="button"
                          disabled={locked}
                          onClick={() => setSize(cfg.size)}
                          className={`rounded-lg border p-2.5 text-left transition ${
                            locked
                              ? 'cursor-not-allowed border-dc-border/50 bg-dc-bg/40 opacity-50'
                              : active
                                ? 'border-dc-ai bg-dc-ai/20 text-dc-text'
                                : 'border-dc-border bg-dc-surface text-dc-muted hover:text-dc-text'
                          }`}
                        >
                          <div className="text-xs font-semibold text-dc-text">
                            {t(cfg.labelKey, undefined, game.locale)}
                          </div>
                          <div className="mt-1 font-mono text-[10px] text-dc-ai">
                            {t('ai.minVram', { vram: cfg.minVramGb }, game.locale)}
                          </div>
                          <div className="font-mono text-[10px] text-dc-muted">
                            {t('ai.inferenceVram', { vram: cfg.inferenceVramGb }, game.locale)}
                          </div>
                          <div className="font-mono text-[10px] text-dc-energy">
                            {formatCurrencyEUR(cfg.setupCostEur, game.locale)}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Dataset selector */}
                <div className="block text-xs text-dc-muted">
                  <span className="mb-1 block">{t('ai.dataset', undefined, game.locale)}</span>
                  <div className="grid max-h-40 grid-cols-1 gap-1.5 overflow-y-auto sm:grid-cols-2">
                    {DATASETS.map((ds) => {
                      const owned = game.ownedDatasetIds.includes(ds.id);
                      const selected = datasetId === ds.id;
                      return (
                        <button
                          key={ds.id}
                          type="button"
                          disabled={!owned}
                          onClick={() => setDatasetId(ds.id)}
                          className={`rounded-lg border px-2.5 py-2 text-left transition ${
                            !owned
                              ? 'cursor-not-allowed border-dc-border/50 bg-dc-bg/40 opacity-50'
                              : selected
                                ? 'border-dc-ai bg-dc-ai/15 text-dc-text'
                                : 'border-dc-border bg-dc-surface text-dc-muted hover:text-dc-text'
                          }`}
                        >
                          <div className="truncate text-[11px] font-medium text-dc-text">
                            {t(ds.nameKey, undefined, game.locale)}
                          </div>
                          <div className="font-mono text-[10px]">
                            {ds.sizeTb} TB · Q{ds.quality}
                            {owned ? '' : ` — ${t('common.locked', undefined, game.locale)}`}
                          </div>
                        </button>
                      );
                    })}
                    {syntheticDatasets.map((ds) => {
                      const selected = datasetId === ds.id;
                      return (
                        <button
                          key={ds.id}
                          type="button"
                          onClick={() => setDatasetId(ds.id)}
                          className={`rounded-lg border px-2.5 py-2 text-left transition ${
                            selected
                              ? 'border-dc-ai bg-dc-ai/15 text-dc-text'
                              : 'border-dc-border bg-dc-surface text-dc-muted hover:text-dc-text'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-1">
                            <span className="truncate text-[11px] font-medium text-dc-text">
                              {t(ds.nameKey, undefined, game.locale)}
                            </span>
                            <span className="shrink-0 rounded bg-dc-ai/20 px-1.5 py-0.5 text-[9px] font-semibold text-dc-ai">
                              {t('ai.syntheticBadge', undefined, game.locale)}
                            </span>
                          </div>
                          <div className="font-mono text-[10px]">
                            {ds.sizeTb} TB · Q{ds.quality}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Assign servers */}
                <div>
                  <div className="mb-1.5 flex items-center justify-between text-xs">
                    <span className="text-dc-muted">{t('ai.assignServers', undefined, game.locale)}</span>
                    <span
                      className={`font-mono text-[11px] ${
                        assignedVram >= sizeCfg.minVramGb ? 'text-dc-money' : 'text-dc-danger'
                      }`}
                    >
                      {formatVramGb(assignedVram, game.locale)} / {sizeCfg.minVramGb} GB · {assignedGpus} GPUs
                    </span>
                  </div>
                  {game.servers.length === 0 ? (
                    <div className="rounded-lg border border-dashed border-dc-border p-3 text-xs text-dc-muted">
                      {t('hardware.noServers', undefined, game.locale)}
                    </div>
                  ) : (
                    <div className="grid max-h-40 grid-cols-1 gap-1.5 overflow-y-auto sm:grid-cols-2">
                      {game.servers.map((s) => {
                        const checked = selectedServerIds.includes(s.id);
                        const disabled = s.status === 'faulted';
                        return (
                          <label
                            key={s.id}
                            className={`flex cursor-pointer items-center justify-between gap-2 rounded-lg border px-2.5 py-2 text-xs transition ${
                              disabled
                                ? 'cursor-not-allowed border-dc-danger/30 bg-dc-bg/30 opacity-50'
                                : checked
                                  ? 'border-dc-ai bg-dc-ai/15 text-dc-text'
                                  : 'border-dc-border bg-dc-surface text-dc-muted'
                            }`}
                          >
                            <div className="flex min-w-0 items-center gap-2">
                              <input
                                type="checkbox"
                                checked={checked}
                                disabled={disabled}
                                onChange={() => toggleServer(s.id)}
                                className="accent-dc-ai"
                              />
                              <span className="min-w-0">
                                <span className="block truncate font-medium text-dc-text">{s.name}</span>
                                <span className="block truncate text-[10px] text-dc-muted">
                                  {serverWorkloadBadge(s, game)}
                                </span>
                              </span>
                            </div>
                            <span className="shrink-0 font-mono text-[10px] text-dc-ai">
                              {s.stats.vramGb} GB
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  )}
                </div>

                {bottleneckKeys.length > 0 && (
                  <div className="rounded-lg border border-dc-energy/40 bg-dc-energy/10 p-2.5">
                    <div className="mb-1 flex items-center gap-1.5 text-[11px] font-semibold text-dc-energy">
                      <AlertTriangle className="h-3.5 w-3.5" />
                      <span>{t('ai.softBottleneckTitle', undefined, game.locale)}</span>
                    </div>
                    <ul className="space-y-1 text-[10px] text-dc-energy">
                      {bottleneckKeys.map((key) => (
                        <li key={key}>{t(key, undefined, game.locale)}</li>
                      ))}
                    </ul>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-dc-border pt-3">
                  <div className="font-mono text-xs text-dc-muted">
                    {t(
                      'ai.setupCost',
                      { cost: formatCurrencyEUR(sizeCfg.setupCostEur, game.locale) },
                      game.locale,
                    )}
                  </div>
                  <button
                    type="button"
                    disabled={!canStart}
                    onClick={handleStartTraining}
                    className="flex items-center gap-1.5 rounded-lg bg-dc-ai px-4 py-2 text-xs font-semibold text-white transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <Play className="h-3.5 w-3.5" />
                    <span>{t('ai.startTraining', undefined, game.locale)}</span>
                  </button>
                </div>
              </div>

              {/* Quality estimation sidebar */}
              <div className="space-y-3 rounded-xl border border-dc-border bg-dc-bg/70 p-4 xl:col-span-5">
                <h4 className="text-xs font-semibold text-dc-text">
                  {t('ai.metric.overall', undefined, game.locale)} ({previewQuality.overall}/100)
                </h4>
                <div className="space-y-2.5">
                  <StatBar label={t('ai.metric.reasoning', undefined, game.locale)} valueText={`${previewQuality.reasoning}`} percent={previewQuality.reasoning} colorClass="bg-dc-ai" />
                  <StatBar label={t('ai.metric.coding', undefined, game.locale)} valueText={`${previewQuality.coding}`} percent={previewQuality.coding} colorClass="bg-dc-compute" />
                  <StatBar label={t('ai.metric.knowledge', undefined, game.locale)} valueText={`${previewQuality.knowledge}`} percent={previewQuality.knowledge} colorClass="bg-dc-money" />
                  <StatBar label={tr('ai.metric.creativity', 'Creatividad', 'Creativity', undefined, game.locale)} valueText={`${Math.min(99, Math.round(previewQuality.knowledge * 0.96))}`} percent={previewQuality.knowledge * 0.96} colorClass="bg-pink-500" />
                  <StatBar label={tr('ai.metric.vision', 'Visión', 'Vision', undefined, game.locale)} valueText={`${Math.round(previewQuality.overall * 0.85)}`} percent={previewQuality.overall * 0.85} colorClass="bg-indigo-400" />
                  <StatBar label={tr('ai.metric.speed', 'Velocidad', 'Speed', undefined, game.locale)} valueText={`${Math.min(99, Math.round(previewQuality.efficiency * 1.05))}`} percent={previewQuality.efficiency * 1.05} colorClass="bg-sky-400" />
                  <StatBar label={t('ai.metric.efficiency', undefined, game.locale)} valueText={`${previewQuality.efficiency}`} percent={previewQuality.efficiency} colorClass="bg-dc-energy" />
                  <StatBar label={tr('ai.metric.reliability', 'Fiabilidad', 'Reliability', undefined, game.locale)} valueText={`${Math.min(99, Math.round((previewQuality.overall + previewQuality.reasoning) / 2))}`} percent={(previewQuality.overall + previewQuality.reasoning) / 2} colorClass="bg-emerald-400" />
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              {/* Header + 5-phase stepper */}
              <div className="rounded-xl border border-dc-border bg-dc-bg/70 p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="text-base font-bold text-dc-text">{selectedModel.name}</h3>
                      <span className="rounded bg-dc-ai/20 px-2 py-0.5 font-mono text-[11px] font-semibold text-dc-ai">
                        {selectedModel.size}
                      </span>
                      <span className="rounded border border-dc-border bg-dc-surface px-2 py-0.5 text-[10px] text-dc-muted">
                        {t(`ai.specialty.${selectedModel.specialty}`, undefined, game.locale)}
                      </span>
                    </div>
                    <p className="mt-1 font-mono text-[11px] text-dc-muted">
                      {t('ai.dataset', undefined, game.locale)}:{' '}
                      {t(
                        resolveDatasetDef(game, selectedModel.datasetId)?.nameKey ?? '',
                        undefined,
                        game.locale,
                      )}{' '}
                      · v1.{selectedModel.createdAtDay}
                      {selectedModel.status === 'training' && (() => {
                        const eta =
                          engines.training?.getActiveTrainingEtaTicks?.(game, selectedModel) ??
                          getTrainingEtaTicksPreview(game, selectedModel);
                        return eta !== null
                          ? ` · ${t('trainingWidget.eta', { eta: formatDurationFromTicks(eta, game.clock.minutesPerTick, game.locale) }, game.locale)}`
                          : '';
                      })()}
                    </p>
                  </div>

                  {selectedModel.status === 'ready' && (
                    <div className="flex flex-wrap items-center gap-2">
                      <select
                        value={publishTier}
                        onChange={(e) => setPublishTier(e.target.value as ApiPriceTier)}
                        className="rounded-lg border border-dc-border bg-dc-surface px-2.5 py-1.5 text-xs text-dc-text"
                      >
                        {API_PRICING_TIERS.map((tier) => (
                          <option key={tier.id} value={tier.id}>
                            {t(tier.nameKey, undefined, game.locale)} ({formatCurrencyEUR(tier.pricePerMillionTokensEur, game.locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 })})
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={() =>
                          dispatchAction({
                            type: 'PUBLISH_MODEL',
                            modelId: selectedModel.id,
                            priceTier: publishTier,
                          })
                        }
                        className="flex items-center gap-1.5 rounded-lg bg-dc-money px-3.5 py-1.5 text-xs font-semibold text-dc-bg hover:brightness-110"
                      >
                        <Rocket className="h-3.5 w-3.5" />
                        <span>{t('ai.publishModel', undefined, game.locale)}</span>
                      </button>
                    </div>
                  )}
                </div>

                {/* 5-phase stepper */}
                <div className="mt-4 grid grid-cols-5 gap-1.5">
                  {PHASES.map((phase, idx) => {
                    const done =
                      selectedModel.status !== 'training' || idx < activePhaseIdx;
                    const current =
                      selectedModel.status === 'training' && idx === activePhaseIdx;
                    return (
                      <div
                        key={phase}
                        className={`rounded-lg border px-2 py-2 text-center transition ${
                          done
                            ? 'border-dc-money/40 bg-dc-money/15 text-dc-money'
                            : current
                              ? 'border-dc-ai bg-dc-ai/20 text-dc-text ring-1 ring-dc-ai/40'
                              : 'border-dc-border bg-dc-surface/50 text-dc-muted'
                        }`}
                      >
                        <div className="flex items-center justify-center gap-1 text-[10px] font-semibold">
                          {done && <CheckCircle2 className="h-3 w-3 shrink-0" />}
                          <span className="truncate">{t(`ai.phase.${phase}`, undefined, game.locale)}</span>
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div className="mt-3">
                  <StatBar
                    percent={selectedModel.progressPct}
                    valueText={formatPercent(selectedModel.progressPct, game.locale, 1)}
                    colorClass="bg-gradient-to-r from-dc-ai to-dc-compute"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
                {/* Quality bars */}
                <div className="space-y-2.5 rounded-xl border border-dc-border bg-dc-bg/70 p-4 xl:col-span-5">
                  <div className="flex items-center justify-between">
                    <h4 className="text-xs font-semibold text-dc-text">
                      {t('ai.metric.overall', undefined, game.locale)}
                    </h4>
                    <span className="font-mono text-sm font-bold text-dc-ai">
                      {activeQuality.overall}/100
                    </span>
                  </div>
                  <StatBar label={t('ai.metric.reasoning', undefined, game.locale)} valueText={`${activeQuality.reasoning}`} percent={activeQuality.reasoning} colorClass="bg-dc-ai" />
                  <StatBar label={t('ai.metric.coding', undefined, game.locale)} valueText={`${activeQuality.coding}`} percent={activeQuality.coding} colorClass="bg-dc-compute" />
                  <StatBar label={t('ai.metric.knowledge', undefined, game.locale)} valueText={`${activeQuality.knowledge}`} percent={activeQuality.knowledge} colorClass="bg-dc-money" />
                  <StatBar label={tr('ai.metric.creativity', 'Creatividad', 'Creativity', undefined, game.locale)} valueText={`${Math.min(99, Math.round(activeQuality.knowledge * 0.96))}`} percent={activeQuality.knowledge * 0.96} colorClass="bg-pink-500" />
                  <StatBar label={tr('ai.metric.vision', 'Visión', 'Vision', undefined, game.locale)} valueText={`${Math.round(activeQuality.overall * 0.85)}`} percent={activeQuality.overall * 0.85} colorClass="bg-indigo-400" />
                  <StatBar label={tr('ai.metric.speed', 'Velocidad', 'Speed', undefined, game.locale)} valueText={`${Math.min(99, Math.round(activeQuality.efficiency * 1.05))}`} percent={activeQuality.efficiency * 1.05} colorClass="bg-sky-400" />
                  <StatBar label={t('ai.metric.efficiency', undefined, game.locale)} valueText={`${activeQuality.efficiency}`} percent={activeQuality.efficiency} colorClass="bg-dc-energy" />
                  <StatBar label={tr('ai.metric.reliability', 'Fiabilidad', 'Reliability', undefined, game.locale)} valueText={`${Math.min(99, Math.round((activeQuality.overall + activeQuality.reasoning) / 2))}`} percent={(activeQuality.overall + activeQuality.reasoning) / 2} colorClass="bg-emerald-400" />

                  {selectedModel.status === 'published' && (
                    <div className="mt-3 space-y-2 border-t border-dc-border pt-3">
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            const idleIds = idleNonFaultedIds(game.servers);
                            setInferenceServerIds(idleIds);
                            setInferencePickerOpen(true);
                          }}
                          className="flex items-center gap-1 rounded-lg border border-dc-compute/50 bg-dc-compute/15 px-2.5 py-1.5 text-[11px] font-medium text-dc-compute hover:bg-dc-compute/25"
                        >
                          <Cpu className="h-3.5 w-3.5" />
                          <span>{t('ai.assignIdleServers', undefined, game.locale)}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setInferencePickerOpen((open) => !open);
                            setInferenceServerIds(idleNonFaultedIds(game.servers));
                          }}
                          className="flex items-center gap-1 rounded-lg border border-dc-border bg-dc-surface px-2.5 py-1.5 text-[11px] font-medium text-dc-text hover:border-dc-compute/40"
                        >
                          <span>{t('ai.addToInference', undefined, game.locale)}</span>
                        </button>
                      </div>
                      {inferencePickerOpen && (
                        <div className="space-y-2 rounded-lg border border-dc-border/70 bg-dc-bg/50 p-2.5">
                          <div className="grid max-h-36 grid-cols-1 gap-1 overflow-y-auto">
                            {game.servers.map((server) => {
                              const trainingLocked = server.workload === 'training';
                              const faulted = server.status === 'faulted';
                              const alreadyServing =
                                (server.inferenceAssignments ?? []).some(
                                  (a) => a.modelId === selectedModel.id,
                                ) ||
                                (server.workload === 'inference' &&
                                  server.assignedProjectId === selectedModel.id);
                              const disabled = trainingLocked || faulted || alreadyServing;
                              const checked = inferenceServerIds.includes(server.id);
                              return (
                                <label
                                  key={server.id}
                                  className={`flex items-center justify-between gap-2 rounded-md border px-2 py-1.5 text-[11px] ${
                                    disabled
                                      ? 'cursor-not-allowed border-dc-border/40 bg-dc-bg/30 opacity-55'
                                      : checked
                                        ? 'cursor-pointer border-dc-compute bg-dc-compute/15 text-dc-text'
                                        : 'cursor-pointer border-dc-border bg-dc-surface text-dc-muted'
                                  }`}
                                >
                                  <span className="flex min-w-0 items-center gap-1.5">
                                    <input
                                      type="checkbox"
                                      checked={checked && !disabled}
                                      disabled={disabled}
                                      onChange={() =>
                                        setInferenceServerIds((prev) =>
                                          prev.includes(server.id)
                                            ? prev.filter((id) => id !== server.id)
                                            : [...prev, server.id],
                                        )
                                      }
                                      className="accent-dc-compute"
                                    />
                                    <span className="truncate">{server.name}</span>
                                  </span>
                                  <span className="shrink-0 rounded bg-dc-active px-1.5 py-0.5 font-mono text-[9px] text-dc-muted">
                                    {serverWorkloadBadge(server, game)}
                                  </span>
                                </label>
                              );
                            })}
                          </div>
                          <div className="flex flex-wrap gap-2">
                            <button
                              type="button"
                              disabled={inferenceServerIds.length === 0}
                              onClick={() => {
                                assignIdleServersToPublished(
                                  selectedModel.id,
                                  inferenceServerIds,
                                );
                                setInferencePickerOpen(false);
                              }}
                              className="rounded-lg bg-dc-compute px-2.5 py-1 text-[11px] font-semibold text-dc-bg hover:brightness-110 disabled:opacity-40"
                            >
                              {t('ai.assignIdleServers', undefined, game.locale)}
                            </button>
                            <button
                              type="button"
                              disabled={inferenceServerIds.length === 0}
                              onClick={() => {
                                addServersToInference(selectedModel.id, inferenceServerIds);
                                setInferencePickerOpen(false);
                              }}
                              className="rounded-lg border border-dc-compute/40 bg-dc-compute/15 px-2.5 py-1 text-[11px] font-semibold text-dc-compute hover:bg-dc-compute/25 disabled:opacity-40"
                            >
                              {t('ai.addToInference', undefined, game.locale)}
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {selectedModel.status !== 'training' && (() => {
                    const blockingContract = getBlockingContract(selectedModel.id);
                    const confirmingDetail = confirmDiscardId === selectedModel.id;
                    return (
                      <div className="mt-3 border-t border-dc-border pt-3">
                        {blockingContract ? (
                          <div className="space-y-1.5">
                            <button
                              type="button"
                              disabled
                              className="flex w-full cursor-not-allowed items-center justify-center gap-1.5 rounded-lg border border-dc-border bg-dc-surface/50 px-3 py-1.5 text-[11px] font-medium text-dc-muted opacity-60"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                              <span>{t('ai.discardModel', undefined, game.locale)}</span>
                            </button>
                            <p className="flex items-start gap-1.5 text-[10px] text-dc-energy">
                              <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" />
                              <span>
                                {t(
                                  'ai.discardBlockedByContract',
                                  { client: blockingContract.clientName },
                                  game.locale,
                                )}
                              </span>
                            </p>
                          </div>
                        ) : confirmingDetail ? (
                          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-dc-danger/45 bg-dc-danger/10 p-2">
                            <span className="text-[11px] font-medium text-dc-danger">
                              {t('ai.discardConfirm', { name: selectedModel.name }, game.locale)}
                            </span>
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => setConfirmDiscardId(null)}
                                className="rounded border border-dc-border bg-dc-surface px-2 py-1 text-[10px] text-dc-text"
                              >
                                {t('common.cancel', undefined, game.locale)}
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDiscardModel(selectedModel.id)}
                                className="rounded bg-dc-danger px-2.5 py-1 text-[10px] font-semibold text-white hover:brightness-110"
                              >
                                {t('common.confirm', undefined, game.locale)}
                              </button>
                            </div>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDiscardId(selectedModel.id)}
                            className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-dc-danger/45 bg-dc-danger/10 px-3 py-1.5 text-[11px] font-medium text-dc-danger transition hover:bg-dc-danger/20"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            <span>{t('ai.discardModel', undefined, game.locale)}</span>
                          </button>
                        )}
                      </div>
                    );
                  })()}
                </div>

                {/* Live scrolling epoch terminal */}
                <div className="flex flex-col rounded-xl border border-dc-border bg-[#070B14] xl:col-span-7">
                  <div className="flex items-center justify-between border-b border-dc-border px-3 py-2">
                    <span className="flex items-center gap-1.5 font-mono text-xs font-semibold text-dc-compute">
                      <Terminal className="h-3.5 w-3.5" />
                      {t('ai.logs.title', undefined, game.locale)}
                    </span>
                    <span className="font-mono text-[10px] text-dc-muted">
                      {t('ai.logs.entries', { count: selectedModel.logs.length }, game.locale)}
                    </span>
                  </div>
                  <div
                    ref={logContainerRef}
                    onScroll={handleLogScroll}
                    className="max-h-72 flex-1 overflow-y-auto p-3 font-mono text-[11px] leading-relaxed"
                  >
                    {selectedModel.logs.length === 0 ? (
                      <span className="text-dc-muted">...</span>
                    ) : (
                      selectedModel.logs.map((entry) => {
                        const resolvedParams =
                          entry.code === 'log.trainingStarted' && entry.params
                            ? (() => {
                                const datasetKey =
                                  typeof entry.params.datasetKey === 'string' && entry.params.datasetKey.length > 0
                                    ? entry.params.datasetKey
                                    : entry.params.dataset !== undefined
                                      ? resolveDatasetDef(game, String(entry.params.dataset))?.nameKey
                                      : undefined;
                                if (!datasetKey) return entry.params;
                                return {
                                  ...entry.params,
                                  dataset: t(datasetKey, undefined, game.locale),
                                };
                              })()
                            : entry.params;
                        return (
                          <div key={entry.id} className="text-dc-text/90">
                            <span className="text-dc-muted">
                              [{formatGameTime({ tickInDay: entry.tickInDay, minutesPerTick: game.clock.minutesPerTick })}]
                            </span>{' '}
                            <span className="text-dc-ai">[{entry.phase}]</span>{' '}
                            <span>{tr(entry.code, entry.code, entry.code, resolvedParams, game.locale)}</span>
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </ModalShell>
  );
}
