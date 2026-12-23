import { useMemo, useState } from 'react';
import {
  ArrowRightLeft,
  Boxes,
  Copy,
  Cpu,
  PackageOpen,
  Pencil,
  Plus,
  Server,
  ShoppingCart,
  Trash2,
  Wrench,
  ShieldCheck,
  X,
} from 'lucide-react';
import { HARDWARE_COMPONENTS, getComponentById, getFacilityDefById } from '@/data';
import {
  formatCurrencyEUR,
  formatNumber,
  formatTflops,
  formatVramGb,
  t,
} from '@/i18n';
import { getModelInferenceVramGb } from '@/sim/availability';
import {
  COMPONENT_SLOTS,
  type ComponentSlot,
  type ServerInstance,
  type ServerWorkload,
} from '@/sim/types';
import { useGameEngines, useGameStore } from '../store/GameStoreContext';
import { tr } from '../utils/i18nHelper';
import {
  availabilitySortRank,
  buildClusterGroupsPreview,
  formatAvailabilityReason,
  getPublishedModels,
  getRackUsedUnitsPreview,
  getServerResaleValueEur,
  getShopPartAvailability,
  isFloorStandRack,
} from '../utils/simHelpers';
import { ModalShell } from './ModalShell';
import { StatBar } from './StatBar';

const AUTO_FLOOR_TARGET = '__auto_floor__';

type HardwareTab = 'servers' | 'shop' | 'inventory' | 'templates' | 'clusters';

function getMountedPartChips(server: ServerInstance): Array<{
  slot: ComponentSlot;
  label: string;
  count: number;
  removable: boolean;
}> {
  const { spec } = server;
  const chips: Array<{
    slot: ComponentSlot;
    label: string;
    count: number;
    removable: boolean;
  }> = [];

  const push = (
    slot: ComponentSlot,
    partId: string | null,
    count: number,
    removable: boolean,
  ) => {
    if (!partId || count <= 0) return;
    const part = getComponentById(partId);
    chips.push({
      slot,
      label: part ? `${count > 1 ? `${count}× ` : ''}${part.name}` : partId,
      count,
      removable,
    });
  };

  push('gpu', spec.gpuId, spec.gpuCount, Boolean(spec.gpuId && spec.gpuCount > 0));
  push('network', spec.networkId, 1, Boolean(spec.networkId));
  push('cpu', spec.cpuId, spec.cpuCount, Boolean(spec.cpuId && spec.cpuCount > 1));
  push('ram', spec.ramId, spec.ramCount, Boolean(spec.ramId && spec.ramCount > 1));
  push('storage', spec.storageId, spec.storageCount, Boolean(spec.storageId && spec.storageCount > 1));
  push('psu', spec.psuId, spec.psuCount, Boolean(spec.psuId && spec.psuCount > 1));
  return chips;
}

function rebalanceWeights(
  assignments: Array<{ modelId: string; weightPct: number }>,
): Array<{ modelId: string; weightPct: number }> {
  if (assignments.length === 0) return [];
  const even = Math.floor(100 / assignments.length);
  let remaining = 100 - even * assignments.length;
  return assignments.map((item) => {
    const extra = remaining > 0 ? 1 : 0;
    remaining -= extra;
    return { modelId: item.modelId, weightPct: even + extra };
  });
}

export function HardwarePanel() {
  const game = useGameStore((s) => s.game);
  const closeModal = useGameStore((s) => s.closeModal);
  const openServerAssembly = useGameStore((s) => s.openServerAssembly);
  const openEditServerModal = useGameStore((s) => s.openEditServerModal);
  const dispatchAction = useGameStore((s) => s.dispatchAction);
  const startCloningRack = useGameStore((s) => s.startCloningRack);
  const engines = useGameEngines();

  const [tab, setTab] = useState<HardwareTab>('servers');
  const [shopSlot, setShopSlot] = useState<ComponentSlot | 'all'>('gpu');
  const [hideUnavailableShop, setHideUnavailableShop] = useState(false);
  const [moveTargets, setMoveTargets] = useState<Record<string, string>>({});
  const [confirmDisassembleId, setConfirmDisassembleId] = useState<string | null>(null);
  const [confirmSellId, setConfirmSellId] = useState<string | null>(null);
  const [addModelPick, setAddModelPick] = useState<Record<string, string>>({});
  const [rackAssignPick, setRackAssignPick] = useState<Record<string, string>>({});

  const clusters = useMemo(
    () => engines.cluster?.buildClusterGroups(game) ?? buildClusterGroupsPreview(game),
    [engines.cluster, game],
  );

  const publishedModels = useMemo(() => getPublishedModels(game), [game]);

  const inventoryItems = useMemo(() => {
    return Object.entries(game.inventory)
      .filter(([, count]) => count > 0)
      .map(([id, count]) => ({ part: getComponentById(id), count }))
      .filter((item): item is { part: NonNullable<ReturnType<typeof getComponentById>>; count: number } => Boolean(item.part));
  }, [game.inventory]);

  const shopItems = useMemo(() => {
    const base = shopSlot === 'all' ? HARDWARE_COMPONENTS : HARDWARE_COMPONENTS.filter((c) => c.slot === shopSlot);
    const ranked = base.map((part) => ({
      part,
      availability: getShopPartAvailability(game, part),
    }));
    ranked.sort(
      (a, b) =>
        availabilitySortRank(a.availability.status) - availabilitySortRank(b.availability.status),
    );
    if (!hideUnavailableShop) return ranked;
    return ranked.filter((item) => item.availability.status !== 'disabled');
  }, [shopSlot, game, hideUnavailableShop]);

  const racksWithServers = useMemo(() => {
    return game.racks.map((rack) => ({
      rack,
      servers: game.servers.filter((s) => s.rackId === rack.id),
    }));
  }, [game.racks, game.servers]);

  const tabs: Array<{ id: HardwareTab; label: string }> = [
    { id: 'servers', label: `${t('hardware.tab.servers', undefined, game.locale)} (${game.servers.length})` },
    { id: 'shop', label: t('hardware.tab.shop', undefined, game.locale) },
    { id: 'inventory', label: `${t('hardware.tab.inventory', undefined, game.locale)} (${inventoryItems.length})` },
    { id: 'templates', label: `${t('hardware.tab.templates', undefined, game.locale)} (${game.templates.length})` },
    { id: 'clusters', label: `${tr('hardware.tab.clusters', 'Clústeres', 'Clusters', undefined, game.locale)} (${clusters.length})` },
  ];

  const handleWorkloadChange = (serverId: string, workload: ServerWorkload) => {
    const server = game.servers.find((s) => s.id === serverId);
    let projectId: string | null = null;
    if (workload === 'training') {
      projectId = game.models.find((m) => m.status === 'training')?.id ?? null;
    } else if (workload === 'inference') {
      projectId = server?.inferenceAssignments[0]?.modelId ?? server?.assignedProjectId ?? null;
    }
    dispatchAction({
      type: 'ASSIGN_SERVER_WORKLOAD',
      serverId,
      workload,
      projectId,
    });
  };

  const dispatchAssignments = (
    server: ServerInstance,
    assignments: Array<{ modelId: string; weightPct: number }>,
  ) => {
    dispatchAction({
      type: 'SET_SERVER_INFERENCE_ASSIGNMENTS',
      serverId: server.id,
      assignments,
    });
  };

  const usedInferenceVram = (server: ServerInstance): number => {
    return (server.inferenceAssignments ?? []).reduce((sum, assignment) => {
      const model = game.models.find((m) => m.id === assignment.modelId);
      if (!model) return sum + assignment.vramGb;
      return sum + getModelInferenceVramGb(game, model.size);
    }, 0);
  };

  return (
    <ModalShell
      title={t('hardware.title', undefined, game.locale)}
      subtitle={`${formatCurrencyEUR(game.economy.balanceEur, game.locale)} · ${game.servers.length} ${t('hardware.tab.servers', undefined, game.locale).toLowerCase()}`}
      icon={<Cpu className="h-4 w-4" />}
      size="xl"
      onClose={closeModal}
      headerActions={
        <button
          type="button"
          onClick={() => openServerAssembly(null)}
          className="flex items-center gap-1.5 rounded-lg bg-dc-money px-3 py-1.5 text-xs font-semibold text-dc-bg transition hover:brightness-110"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>{t('hardware.openAssembly', undefined, game.locale)}</span>
        </button>
      }
    >
      <div className="mb-4 flex flex-wrap gap-1 rounded-lg border border-dc-border bg-dc-bg/75 p-1">
        {tabs.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            className={`rounded-md px-3 py-1.5 text-xs font-medium transition ${
              tab === item.id
                ? 'bg-dc-active text-dc-text ring-1 ring-dc-compute/40'
                : 'text-dc-muted hover:text-dc-text'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {tab === 'servers' && (
        <div className="space-y-4">
          {game.racks.length > 0 && (
            <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
              {racksWithServers.map(({ rack, servers }) => {
                const used =
                  engines.cluster?.getRackUsedUnits(game, rack.id) ??
                  getRackUsedUnitsPreview(game, rack.id);
                const pick = rackAssignPick[rack.id] ?? '';
                return (
                  <div
                    key={rack.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-dc-border bg-dc-bg/70 px-3 py-2"
                  >
                    <div className="min-w-0">
                      <div className="truncate text-xs font-semibold text-dc-text">
                        {isFloorStandRack(rack)
                          ? `${t('hardware.floorSpotLabel', undefined, game.locale)} (${rack.label})`
                          : rack.label}
                      </div>
                      <div className="font-mono text-[10px] text-dc-muted">
                        {used}/{rack.capacityU}U · {servers.length}{' '}
                        {t('hardware.tab.servers', undefined, game.locale).toLowerCase()} ·{' '}
                        {t(getFacilityDefById(rack.facilityId).nameKey, undefined, game.locale)}
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <select
                        value={pick}
                        onChange={(e) =>
                          setRackAssignPick((prev) => ({ ...prev, [rack.id]: e.target.value }))
                        }
                        className="max-w-[160px] rounded-md border border-dc-border bg-dc-surface px-2 py-1 text-[10px] text-dc-text outline-none focus:border-dc-compute"
                      >
                        <option value="">{t('inference.selectModel', undefined, game.locale)}</option>
                        {publishedModels.map((model) => (
                          <option key={model.id} value={model.id}>
                            {model.name}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        disabled={!pick || servers.length === 0}
                        onClick={() => {
                          const model = publishedModels.find((m) => m.id === pick);
                          if (!model) return;
                          const needed = getModelInferenceVramGb(game, model.size);
                          const ids = servers
                            .filter((s) => s.stats.vramGb >= needed)
                            .map((s) => s.id);
                          if (ids.length === 0) return;
                          dispatchAction({
                            type: 'BATCH_SET_SERVER_WORKLOAD',
                            serverIds: ids,
                            workload: 'inference',
                            projectId: model.id,
                          });
                          for (const server of servers) {
                            if (server.stats.vramGb < needed) continue;
                            dispatchAssignments(server, [{ modelId: model.id, weightPct: 100 }]);
                          }
                        }}
                        className="rounded-md border border-dc-compute/50 bg-dc-compute/15 px-2 py-1 text-[10px] font-medium text-dc-compute hover:bg-dc-compute/25 disabled:opacity-40"
                      >
                        {t('inference.batchAssign', undefined, game.locale)}
                      </button>
                      <button
                        type="button"
                        onClick={() => startCloningRack(rack.id)}
                        className="flex items-center gap-1 rounded-md border border-dc-ai/50 bg-dc-ai/15 px-2 py-1 text-[10px] font-medium text-dc-ai hover:bg-dc-ai/25"
                      >
                        <Copy className="h-3 w-3" />
                        <span>{t('hardware.cloneRack', undefined, game.locale)}</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {game.servers.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-dc-border bg-dc-bg/40 p-10 text-center">
              <Server className="h-8 w-8 text-dc-muted" />
              <p className="text-sm text-dc-muted">
                {t('hardware.noServers', undefined, game.locale)}
              </p>
              <button
                type="button"
                onClick={() => openServerAssembly(null)}
                className="flex items-center gap-1.5 rounded-lg bg-dc-compute px-4 py-2 text-xs font-semibold text-dc-bg hover:brightness-110"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>{t('hardware.openAssembly', undefined, game.locale)}</span>
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
              {game.servers.map((server) => {
                const rack = game.racks.find((r) => r.id === server.rackId);
                const resale = getServerResaleValueEur(
                  server.stats.buildCostEur,
                  game.economy.hardwareResaleFactor,
                );
                const healthBadge =
                  server.status === 'faulted'
                    ? 'border-dc-danger/50 bg-dc-danger/15 text-dc-danger'
                    : server.status === 'throttled'
                      ? 'border-dc-energy/50 bg-dc-energy/15 text-dc-energy'
                      : 'border-dc-money/40 bg-dc-money/15 text-dc-money';
                const serverU = server.stats.rackUnits > 0 ? server.stats.rackUnits : 2;
                const moveOptions = game.racks
                  .filter(
                    (r) =>
                      r.id !== server.rackId &&
                      Boolean(game.facilities[r.facilityId]?.unlocked),
                  )
                  .map((r) => {
                    const used =
                      engines.cluster?.getRackUsedUnits(game, r.id) ??
                      getRackUsedUnitsPreview(game, r.id);
                    return {
                      rack: r,
                      freeU: Math.max(0, r.capacityU - used),
                    };
                  });
                const firstFitRack =
                  moveOptions.find((opt) => opt.freeU >= serverU)?.rack.id ?? AUTO_FLOOR_TARGET;
                const rawTarget = moveTargets[server.id];
                const selectedTargetRackId =
                  rawTarget === AUTO_FLOOR_TARGET ||
                  (rawTarget && moveOptions.some((opt) => opt.rack.id === rawTarget))
                    ? rawTarget
                    : firstFitRack;
                const isAutoFloorTarget = selectedTargetRackId === AUTO_FLOOR_TARGET;
                const selectedTargetOpt = isAutoFloorTarget
                  ? undefined
                  : moveOptions.find((opt) => opt.rack.id === selectedTargetRackId);
                const canMove =
                  isAutoFloorTarget || Boolean(selectedTargetOpt && selectedTargetOpt.freeU >= serverU);
                const isConfirmingDisassemble = confirmDisassembleId === server.id;
                const isConfirmingSell = confirmSellId === server.id;
                const partChips = getMountedPartChips(server);
                const assignments = server.inferenceAssignments ?? [];
                const usedVram = usedInferenceVram(server);
                const freeVram = Math.max(0, server.stats.vramGb - usedVram);
                const assignedIds = new Set(assignments.map((a) => a.modelId));
                const addableModels = publishedModels.filter((model) => {
                  if (assignedIds.has(model.id)) return false;
                  return getModelInferenceVramGb(game, model.size) <= freeVram;
                });
                const pickedModelId = addModelPick[server.id] ?? '';

                return (
                  <div
                    key={server.id}
                    className="rounded-xl border border-dc-border bg-dc-bg/70 p-4"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <h3 className="truncate text-sm font-semibold text-dc-text">
                            {server.name}
                          </h3>
                          <span className={`rounded border px-1.5 py-0.5 text-[10px] font-medium ${healthBadge}`}>
                            {t(`health.${server.status}`, undefined, game.locale)}
                          </span>
                        </div>
                        <p className="mt-0.5 font-mono text-[10px] text-dc-muted">
                          {isFloorStandRack(rack)
                            ? `${t('hardware.floorSpotLabel', undefined, game.locale)} (${rack?.label ?? server.rackId})`
                            : rack?.label ?? server.rackId}{' '}
                          · {t(getFacilityDefById(server.facilityId).nameKey, undefined, game.locale)}
                        </p>
                      </div>
                      <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => openEditServerModal(server.id)}
                          className="flex items-center gap-1 rounded-md border border-dc-compute/50 bg-dc-compute/15 px-2.5 py-1 text-[10px] font-semibold text-dc-compute transition hover:bg-dc-compute/25"
                        >
                          <Pencil className="h-3 w-3" />
                          <span>{t('hardware.editParts', undefined, game.locale)}</span>
                        </button>
                      </div>
                    </div>

                    <div className="mt-3 grid grid-cols-4 gap-2 font-mono text-[11px]">
                      <div>
                        <span className="block text-[9px] text-dc-muted">TFLOPS</span>
                        <span className="text-dc-compute">{formatNumber(server.stats.computeTflops, game.locale, 0)}</span>
                      </div>
                      <div>
                        <span className="block text-[9px] text-dc-muted">VRAM</span>
                        <span className="text-dc-ai">{formatVramGb(server.stats.vramGb, game.locale)}</span>
                      </div>
                      <div>
                        <span className="block text-[9px] text-dc-muted">RAM</span>
                        <span className="text-dc-text">{server.stats.ramGb} GB</span>
                      </div>
                      <div>
                        <span className="block text-[9px] text-dc-muted">W</span>
                        <span className="text-dc-energy">{server.stats.loadWatts} W</span>
                      </div>
                    </div>

                    {partChips.length > 0 && (
                      <div className="mt-3 space-y-1">
                        <span className="block text-[9px] uppercase tracking-wide text-dc-muted">
                          {t('hardware.mountedParts', undefined, game.locale)}
                        </span>
                        <div className="flex flex-wrap gap-1">
                          {partChips.map((chip) => (
                            <div
                              key={chip.slot}
                              className="inline-flex items-center gap-1 rounded border border-dc-border bg-dc-surface px-1.5 py-0.5 font-mono text-[10px] text-dc-text"
                            >
                              <span className="max-w-[140px] truncate">{chip.label}</span>
                              {chip.removable && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    dispatchAction({
                                      type: 'STRIP_SERVER_PART',
                                      serverId: server.id,
                                      slot: chip.slot,
                                      sellDirectly: false,
                                    })
                                  }
                                  title={t('hardware.stripPartTooltip', undefined, game.locale)}
                                  className="inline-flex items-center gap-0.5 rounded bg-dc-energy/15 px-1 py-0.5 text-[9px] font-semibold text-dc-energy transition hover:bg-dc-energy/30"
                                >
                                  <X className="h-2.5 w-2.5" />
                                  <span>{t('hardware.stripPart', undefined, game.locale)}</span>
                                </button>
                              )}
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    <div className="mt-3">
                      <StatBar
                        label={t('hardware.wear', undefined, game.locale)}
                        valueText={`${Math.round(server.wear)}%`}
                        percent={server.wear}
                        colorClass={
                          server.wear > 75
                            ? 'bg-dc-danger'
                            : server.wear > 45
                              ? 'bg-dc-energy'
                              : 'bg-dc-money'
                        }
                        heightClass="h-1.5"
                      />
                    </div>

                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-0.5 rounded-lg border border-dc-border bg-dc-surface p-0.5">
                        {(['idle', 'training', 'inference'] as ServerWorkload[]).map((wl) => {
                          const active = server.workload === wl;
                          return (
                            <button
                              key={wl}
                              type="button"
                              onClick={() => handleWorkloadChange(server.id, wl)}
                              className={`rounded px-2 py-1 text-[10px] font-medium transition ${
                                active
                                  ? wl === 'training'
                                    ? 'bg-dc-ai/25 text-dc-ai'
                                    : wl === 'inference'
                                      ? 'bg-dc-compute/25 text-dc-compute'
                                      : 'bg-dc-active text-dc-text'
                                  : 'text-dc-muted hover:text-dc-text'
                              }`}
                            >
                              {t(`workload.${wl}`, undefined, game.locale)}
                            </button>
                          );
                        })}
                      </div>

                      <div className="flex items-center gap-1.5">
                        {server.status === 'faulted' ? (
                          <button
                            type="button"
                            onClick={() => dispatchAction({ type: 'REPAIR_SERVER', serverId: server.id })}
                            className="flex items-center gap-1 rounded-md bg-dc-danger px-2.5 py-1 text-[10px] font-semibold text-white hover:brightness-110"
                          >
                            <Wrench className="h-3 w-3" />
                            <span>{t('common.repair', undefined, game.locale)}</span>
                          </button>
                        ) : (
                          server.wear >= 20 && (
                            <button
                              type="button"
                              onClick={() => dispatchAction({ type: 'MAINTAIN_SERVER', serverId: server.id })}
                              className="flex items-center gap-1 rounded-md border border-dc-energy/50 bg-dc-energy/15 px-2.5 py-1 text-[10px] font-medium text-dc-energy hover:bg-dc-energy/25"
                            >
                              <ShieldCheck className="h-3 w-3" />
                              <span>{t('common.maintain', undefined, game.locale)}</span>
                            </button>
                          )
                        )}
                      </div>
                    </div>

                    <div className="mt-3 space-y-2 rounded-lg border border-dc-border/70 bg-dc-surface/60 p-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[10px] font-semibold text-dc-text">
                          {t('hardware.multiModelSlots', undefined, game.locale)}
                        </span>
                        <span className="font-mono text-[10px] text-dc-ai">
                          {t('inference.freeVram', { vram: Math.round(freeVram) }, game.locale)}
                        </span>
                      </div>
                      <StatBar
                        label={t('ai.inferenceVram', { vram: Math.round(usedVram) }, game.locale)}
                        valueText={`${Math.round(usedVram)} / ${server.stats.vramGb} GB`}
                        percent={server.stats.vramGb > 0 ? (usedVram / server.stats.vramGb) * 100 : 0}
                        colorClass={usedVram > server.stats.vramGb ? 'bg-dc-danger' : 'bg-dc-ai'}
                        heightClass="h-1.5"
                      />
                      <div className="flex flex-wrap gap-1">
                        {assignments.map((assignment) => {
                          const model = game.models.find((m) => m.id === assignment.modelId);
                          const vram = model
                            ? getModelInferenceVramGb(game, model.size)
                            : assignment.vramGb;
                          return (
                            <div
                              key={assignment.modelId}
                              className="inline-flex items-center gap-1 rounded border border-dc-compute/40 bg-dc-compute/10 px-1.5 py-0.5 font-mono text-[10px] text-dc-text"
                            >
                              <span className="max-w-[120px] truncate">
                                {model?.name ?? assignment.modelId}
                              </span>
                              <span className="text-dc-muted">
                                {t('inference.weightPct', { pct: assignment.weightPct }, game.locale)}
                              </span>
                              <span className="text-dc-ai">{vram} GB</span>
                              <button
                                type="button"
                                onClick={() =>
                                  dispatchAssignments(
                                    server,
                                    rebalanceWeights(
                                      assignments
                                        .filter((a) => a.modelId !== assignment.modelId)
                                        .map((a) => ({ modelId: a.modelId, weightPct: a.weightPct })),
                                    ),
                                  )
                                }
                                className="text-dc-muted hover:text-dc-danger"
                              >
                                <X className="h-2.5 w-2.5" />
                              </button>
                            </div>
                          );
                        })}
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <select
                          value={pickedModelId}
                          onChange={(e) =>
                            setAddModelPick((prev) => ({ ...prev, [server.id]: e.target.value }))
                          }
                          className="min-w-0 flex-1 rounded-md border border-dc-border bg-dc-bg px-2 py-1 text-[10px] text-dc-text outline-none focus:border-dc-compute"
                        >
                          <option value="">{t('inference.selectModel', undefined, game.locale)}</option>
                          {addableModels.map((model) => (
                            <option key={model.id} value={model.id}>
                              {model.name} · {getModelInferenceVramGb(game, model.size)} GB
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          disabled={!pickedModelId}
                          onClick={() => {
                            if (!pickedModelId) return;
                            dispatchAssignments(
                              server,
                              rebalanceWeights([
                                ...assignments.map((a) => ({
                                  modelId: a.modelId,
                                  weightPct: a.weightPct,
                                })),
                                { modelId: pickedModelId, weightPct: 0 },
                              ]),
                            );
                            setAddModelPick((prev) => ({ ...prev, [server.id]: '' }));
                          }}
                          className="rounded-md border border-dc-ai/50 bg-dc-ai/15 px-2 py-1 text-[10px] font-medium text-dc-ai hover:bg-dc-ai/25 disabled:opacity-40"
                        >
                          {t('inference.addModel', undefined, game.locale)}
                        </button>
                      </div>
                    </div>

                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-dc-border/60 pt-2.5">
                      <div className="flex min-w-0 flex-1 items-center gap-1.5">
                        <select
                          value={selectedTargetRackId}
                          onChange={(e) =>
                            setMoveTargets((prev) => ({
                              ...prev,
                              [server.id]: e.target.value,
                            }))
                          }
                          aria-label={t('hardware.moveToRack', undefined, game.locale)}
                          className="min-w-0 max-w-[220px] flex-1 rounded-md border border-dc-border bg-dc-surface px-2 py-1 text-[10px] text-dc-text outline-none focus:border-dc-compute"
                        >
                          <option value={AUTO_FLOOR_TARGET}>
                            {t('hardware.freeFloorOption', undefined, game.locale)}
                          </option>
                          {moveOptions.map((opt) => (
                            <option
                              key={opt.rack.id}
                              value={opt.rack.id}
                              disabled={opt.freeU < serverU}
                            >
                              {opt.rack.label} ·{' '}
                              {t(getFacilityDefById(opt.rack.facilityId).nameKey, undefined, game.locale)}{' '}
                              ({t('hardware.freeU', { free: opt.freeU }, game.locale)})
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          disabled={!canMove}
                          onClick={() => {
                            if (isAutoFloorTarget) {
                              dispatchAction({
                                type: 'MOVE_SERVER_TO_RACK',
                                serverId: server.id,
                                targetFacilityId: game.activeFacilityId,
                                targetRackId: '',
                                autoPlaceOnFloor: true,
                              });
                              return;
                            }
                            if (!selectedTargetOpt) return;
                            dispatchAction({
                              type: 'MOVE_SERVER_TO_RACK',
                              serverId: server.id,
                              targetFacilityId: selectedTargetOpt.rack.facilityId,
                              targetRackId: selectedTargetOpt.rack.id,
                            });
                          }}
                          className="flex shrink-0 items-center gap-1 rounded-md border border-dc-compute/50 bg-dc-compute/15 px-2 py-1 text-[10px] font-medium text-dc-compute transition hover:bg-dc-compute/25 disabled:opacity-40"
                        >
                          <ArrowRightLeft className="h-3 w-3" />
                          <span>{t('hardware.moveButton', undefined, game.locale)}</span>
                        </button>
                      </div>
                    </div>

                    <div className="mt-2 flex flex-wrap items-center justify-end gap-1.5">
                      {!isConfirmingDisassemble ? (
                        <button
                          type="button"
                          onClick={() => {
                            setConfirmSellId(null);
                            setConfirmDisassembleId(server.id);
                          }}
                          title={t('hardware.disassembleHint', undefined, game.locale)}
                          className="flex shrink-0 items-center gap-1 rounded-md border border-dc-energy/50 bg-dc-energy/10 px-2 py-1 text-[10px] font-medium text-dc-energy transition hover:bg-dc-energy/20"
                        >
                          <PackageOpen className="h-3 w-3" />
                          <span>{t('hardware.disassemble', undefined, game.locale)} (100%)</span>
                        </button>
                      ) : (
                        <div className="flex shrink-0 items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setConfirmDisassembleId(null)}
                            className="rounded border border-dc-border px-1.5 py-1 text-[10px] text-dc-muted hover:text-dc-text"
                          >
                            {t('common.cancel', undefined, game.locale)}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              dispatchAction({
                                type: 'DISASSEMBLE_SERVER',
                                serverId: server.id,
                              });
                              setConfirmDisassembleId(null);
                            }}
                            title={t('hardware.disassembleHint', undefined, game.locale)}
                            className="flex items-center gap-1 rounded bg-dc-energy px-2 py-1 text-[10px] font-semibold text-dc-bg hover:brightness-110"
                          >
                            <PackageOpen className="h-3 w-3" />
                            <span>{t('common.confirm', undefined, game.locale)} (100%)</span>
                          </button>
                        </div>
                      )}

                      {!isConfirmingSell ? (
                        <button
                          type="button"
                          onClick={() => {
                            setConfirmDisassembleId(null);
                            setConfirmSellId(server.id);
                          }}
                          className="flex shrink-0 items-center gap-1 rounded-md border border-dc-danger/50 bg-dc-danger/10 px-2.5 py-1 text-[10px] font-semibold text-dc-danger transition hover:bg-dc-danger/20"
                        >
                          <Trash2 className="h-3 w-3" />
                          <span>
                            {t(
                              'hardware.sellServer',
                              { eur: formatCurrencyEUR(resale, game.locale) },
                              game.locale,
                            )}
                          </span>
                        </button>
                      ) : (
                        <div className="flex shrink-0 items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setConfirmSellId(null)}
                            className="rounded border border-dc-border px-1.5 py-1 text-[10px] text-dc-muted hover:text-dc-text"
                          >
                            {t('common.cancel', undefined, game.locale)}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              dispatchAction({ type: 'SELL_SERVER', serverId: server.id });
                              setConfirmSellId(null);
                            }}
                            className="flex items-center gap-1 rounded bg-dc-danger px-2.5 py-1 text-[10px] font-semibold text-white hover:brightness-110"
                          >
                            <Trash2 className="h-3 w-3" />
                            <span>
                              {t(
                                'hardware.sellServerConfirm',
                                { eur: formatCurrencyEUR(resale, game.locale) },
                                game.locale,
                              )}
                            </span>
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {tab === 'shop' && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setShopSlot('all')}
              className={`rounded-md border px-2.5 py-1 text-[11px] font-medium transition ${
                shopSlot === 'all'
                  ? 'border-dc-compute bg-dc-compute/15 text-dc-compute'
                  : 'border-dc-border bg-dc-bg/60 text-dc-muted hover:text-dc-text'
              }`}
            >
              {tr('hardware.filterAll', 'Todo', 'All', undefined, game.locale)}
            </button>
            {COMPONENT_SLOTS.map((slot) => (
              <button
                key={slot}
                type="button"
                onClick={() => setShopSlot(slot)}
                className={`rounded-md border px-2.5 py-1 text-[11px] font-medium transition ${
                  shopSlot === slot
                    ? 'border-dc-compute bg-dc-compute/15 text-dc-compute'
                    : 'border-dc-border bg-dc-bg/60 text-dc-muted hover:text-dc-text'
                }`}
              >
                {t(`slot.${slot}`, undefined, game.locale).replace(/^\d+\.\s*/, '')}
              </button>
            ))}
            <label className="ml-auto flex items-center gap-1 text-[10px] text-dc-muted">
              <input
                type="checkbox"
                checked={hideUnavailableShop}
                onChange={(e) => setHideUnavailableShop(e.target.checked)}
                className="rounded border-dc-border bg-dc-bg accent-dc-compute"
              />
              {t('availability.hideUnavailable', undefined, game.locale)}
            </label>
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {shopItems.map(({ part, availability }) => {
              const disabled = availability.status === 'disabled';
              return (
                <div
                  key={part.id}
                  className={`flex flex-col justify-between rounded-xl border p-3 ${
                    disabled
                      ? 'border-dc-border/50 bg-dc-bg/40 opacity-50 grayscale-[40%]'
                      : 'border-dc-border bg-dc-bg/70'
                  }`}
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <span className="block font-mono text-[10px] uppercase text-dc-muted">
                          {part.brand} · {t(`slot.${part.slot}`, undefined, game.locale).replace(/^\d+\.\s*/, '')}
                        </span>
                        <h4 className="truncate text-xs font-semibold text-dc-text">
                          {part.name}
                        </h4>
                      </div>
                      <span className="shrink-0 rounded bg-dc-active px-1.5 py-0.5 font-mono text-[10px] text-dc-muted">
                        T{part.tier}
                      </span>
                    </div>
                    <div className="mt-2 flex flex-wrap gap-1.5 font-mono text-[10px] text-dc-muted">
                      {part.vramGb && <span className="text-dc-ai">{part.vramGb}GB VRAM</span>}
                      {part.tflopsFp16 && <span className="text-dc-compute">{part.tflopsFp16} TF</span>}
                      {part.ramGb && <span>{part.ramGb}GB</span>}
                      {part.storageTb && <span>{part.storageTb}TB</span>}
                      {part.psuCapacityWatts && <span>{part.psuCapacityWatts}W</span>}
                      {part.coolingCapacityWatts && <span>≤{part.coolingCapacityWatts}W</span>}
                      {part.bandwidthGbps && <span>{part.bandwidthGbps}G</span>}
                      {part.loadWatts > 0 && <span className="text-dc-energy">{part.loadWatts}W</span>}
                    </div>
                    {availability.reasons.length > 0 && (
                      <div className="mt-1.5 flex flex-wrap gap-1">
                        {availability.reasons.map((reason, idx) => (
                          <span
                            key={`${reason.code}_${idx}`}
                            className="rounded border border-dc-danger/40 bg-dc-danger/10 px-1.5 py-0.5 font-mono text-[10px] text-dc-danger"
                          >
                            {formatAvailabilityReason(reason, game.locale)}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                  <div className="mt-3 flex items-center justify-between gap-2 border-t border-dc-border/60 pt-2.5">
                    <div className="font-mono">
                      <span className="block text-xs font-semibold text-dc-money">
                        {t(
                          'hardware.shopEffectivePrice',
                          { eur: formatCurrencyEUR(availability.effectivePriceEur, game.locale) },
                          game.locale,
                        )}
                      </span>
                      <span className="text-[10px] text-dc-muted">
                        {t('common.stock', { count: availability.ownedQty }, game.locale)}
                      </span>
                    </div>
                    <button
                      type="button"
                      disabled={disabled}
                      onClick={() =>
                        dispatchAction({ type: 'BUY_COMPONENT', componentId: part.id, quantity: 1 })
                      }
                      className="flex items-center gap-1 rounded-lg bg-dc-compute/90 px-2.5 py-1.5 text-[11px] font-semibold text-dc-bg transition hover:bg-dc-compute disabled:opacity-40"
                    >
                      <ShoppingCart className="h-3 w-3" />
                      <span>{t('common.buy', undefined, game.locale)}</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {tab === 'inventory' && (
        <div>
          {inventoryItems.length === 0 ? (
            <div className="rounded-xl border border-dashed border-dc-border bg-dc-bg/40 p-10 text-center text-sm text-dc-muted">
              {tr('hardware.emptyInventory', 'Tu inventario está vacío. Compra piezas en la tienda o monta directamente.', 'Your inventory is empty. Buy parts in the shop or assemble directly.', undefined, game.locale)}
            </div>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-dc-border bg-dc-bg/60">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-dc-border bg-dc-surface text-[10px] uppercase text-dc-muted">
                  <tr>
                    <th className="px-3 py-2">{tr('hardware.colPart', 'Componente', 'Component', undefined, game.locale)}</th>
                    <th className="px-3 py-2">{tr('hardware.colSlot', 'Slot', 'Slot', undefined, game.locale)}</th>
                    <th className="px-3 py-2 text-right">{t('assembly.quantity', undefined, game.locale)}</th>
                    <th className="px-3 py-2 text-right">{t('common.sell', undefined, game.locale)}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-dc-border/60 font-mono">
                  {inventoryItems.map(({ part, count }) => {
                    const resale = Math.round(part.priceEur * game.economy.hardwareResaleFactor);
                    return (
                      <tr key={part.id} className="hover:bg-dc-active/40">
                        <td className="px-3 py-2 font-sans font-medium text-dc-text">
                          {part.brand} {part.name}
                        </td>
                        <td className="px-3 py-2 text-dc-muted">
                          {t(`slot.${part.slot}`, undefined, game.locale).replace(/^\d+\.\s*/, '')}
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums text-dc-compute">
                          ×{count}
                        </td>
                        <td className="px-3 py-2 text-right">
                          <button
                            type="button"
                            onClick={() =>
                              dispatchAction({
                                type: 'SELL_COMPONENT',
                                componentId: part.id,
                                quantity: 1,
                              })
                            }
                            className="rounded border border-dc-border px-2 py-0.5 text-[11px] text-dc-muted transition hover:border-dc-danger/60 hover:text-dc-danger"
                          >
                            {t('common.sell', undefined, game.locale)} ({formatCurrencyEUR(resale, game.locale)})
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {tab === 'templates' && (
        <div>
          {game.templates.length === 0 ? (
            <div className="rounded-xl border border-dashed border-dc-border bg-dc-bg/40 p-10 text-center text-sm text-dc-muted">
              {t('hardware.noTemplates', undefined, game.locale)}
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
              {game.templates.map((tpl) => {
                const defaultRack =
                  game.racks.find((r) => {
                    const used =
                      engines.cluster?.getRackUsedUnits(game, r.id) ??
                      getRackUsedUnitsPreview(game, r.id);
                    return r.capacityU - used >= (tpl.stats.rackUnits > 0 ? tpl.stats.rackUnits : 2);
                  }) ?? game.racks[0];
                return (
                  <div
                    key={tpl.id}
                    className="rounded-xl border border-dc-border bg-dc-bg/70 p-4"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <h4 className="truncate text-sm font-semibold text-dc-text">{tpl.name}</h4>
                      <button
                        type="button"
                        onClick={() =>
                          dispatchAction({ type: 'DELETE_TEMPLATE', templateId: tpl.id })
                        }
                        className="text-dc-muted hover:text-dc-danger"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <div className="mt-2 grid grid-cols-2 gap-1.5 font-mono text-[11px]">
                      <span className="text-dc-compute">{formatTflops(tpl.stats.computeTflops, game.locale)}</span>
                      <span className="text-dc-ai">{formatVramGb(tpl.stats.vramGb, game.locale)}</span>
                      <span className="text-dc-energy">{tpl.stats.loadWatts} W</span>
                      <span className="text-dc-money">{formatCurrencyEUR(tpl.stats.buildCostEur, game.locale)}</span>
                    </div>
                    <button
                      type="button"
                      disabled={!defaultRack}
                      onClick={() => openServerAssembly(tpl.id)}
                      className="mt-3 flex w-full items-center justify-center gap-1.5 rounded-lg bg-dc-money/90 px-3 py-1.5 text-xs font-semibold text-dc-bg hover:bg-dc-money disabled:opacity-40"
                    >
                      <Copy className="h-3.5 w-3.5" />
                      <span>{t('assembly.duplicateButton', undefined, game.locale)}</span>
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {tab === 'clusters' && (
        <div className="space-y-3">
          {clusters.length === 0 ? (
            <div className="rounded-xl border border-dashed border-dc-border bg-dc-bg/40 p-10 text-center text-sm text-dc-muted">
              {t('hardware.noServers', undefined, game.locale)}
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {clusters.map((cluster) => {
                const tplName =
                  cluster.templateId === 'custom'
                    ? tr('hardware.customBuild', 'Configuración personalizada', 'Custom build', undefined, game.locale)
                    : game.templates.find((tpl) => tpl.id === cluster.templateId)?.name ?? cluster.templateId;
                return (
                  <div
                    key={cluster.key}
                    className="rounded-xl border border-dc-border bg-dc-bg/70 p-4"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <Boxes className="h-4 w-4 text-dc-compute" />
                        <span className="text-sm font-semibold text-dc-text">{tplName}</span>
                      </div>
                      <span className="rounded bg-dc-active px-2 py-0.5 font-mono text-[10px] text-dc-text">
                        {t(`workload.${cluster.workload}`, undefined, game.locale)}
                      </span>
                    </div>
                    <div className="mt-2 grid grid-cols-3 gap-2 font-mono text-[11px]">
                      <div>
                        <span className="block text-[9px] text-dc-muted">{t('common.active', undefined, game.locale)}</span>
                        <span className="text-dc-money">{cluster.activeCount}</span>
                        {cluster.faultedCount > 0 && (
                          <span className="ml-1 text-dc-danger">({cluster.faultedCount}!)</span>
                        )}
                      </div>
                      <div>
                        <span className="block text-[9px] text-dc-muted">TFLOPS</span>
                        <span className="text-dc-compute">{formatNumber(cluster.totalComputeTflops, game.locale, 0)}</span>
                      </div>
                      <div>
                        <span className="block text-[9px] text-dc-muted">VRAM</span>
                        <span className="text-dc-ai">{formatVramGb(cluster.totalVramGb, game.locale)}</span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </ModalShell>
  );
}
