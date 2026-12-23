import { useEffect, useMemo, useState, type ComponentType } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  Cpu,
  Plus,
  Minus,
  Save,
  Server,
  Trash2,
  XCircle,
} from 'lucide-react';
import { getComponentById, getComponentsBySlot, getFacilityDefById } from '@/data';
import {
  formatCurrencyEUR,
  formatNumber,
  formatTempC,
  formatTflops,
  formatVramGb,
  t,
} from '@/i18n';
import type { ServerCutawayCanvasProps } from '@/render';
import { evaluateBuildReadiness } from '@/sim/availability';
import {
  COMPONENT_SLOTS,
  type ComponentSlot,
  type HardwareComponent,
  type ServerBuildSpec,
} from '@/sim/types';
import { useGameEngines, useGameStore } from '../store/GameStoreContext';
import { tr } from '../utils/i18nHelper';
import {
  availabilitySortRank,
  countRecordQty,
  evaluatePartAvailability,
  evaluateServerBuildPreview,
  formatAvailabilityReason,
  formatSoftWarningLabel,
  getBuildSoftWarnings,
  getMaxFitForChassis,
  getRackUsedUnitsPreview,
  isFloorStandRack,
  specPartQuantity,
} from '../utils/simHelpers';
import { ModalShell } from './ModalShell';

const AUTO_FLOOR_TARGET = '__auto_floor__';

interface ServerAssemblyModalProps {
  ServerCutawayCanvas: ComponentType<ServerCutawayCanvasProps>;
  editingServerId?: string | null;
}

const SLOT_TO_SPEC_KEY: Record<ComponentSlot, keyof ServerBuildSpec> = {
  chassis: 'chassisId',
  motherboard: 'motherboardId',
  cpu: 'cpuId',
  ram: 'ramId',
  gpu: 'gpuId',
  storage: 'storageId',
  psu: 'psuId',
  cooling: 'coolingId',
  network: 'networkId',
};

const COUNT_SLOTS: Partial<
  Record<ComponentSlot, { key: 'cpuCount' | 'ramCount' | 'gpuCount' | 'storageCount' | 'psuCount'; min: number }>
> = {
  cpu: { key: 'cpuCount', min: 1 },
  ram: { key: 'ramCount', min: 1 },
  gpu: { key: 'gpuCount', min: 0 },
  storage: { key: 'storageCount', min: 1 },
  psu: { key: 'psuCount', min: 1 },
};

function createStarterBuildSpec(): ServerBuildSpec {
  return {
    chassisId: 'chassis_tower_dev',
    motherboardId: 'mb_xserver_m100',
    cpuId: 'cpu_vertex_7600',
    cpuCount: 1,
    ramId: 'ram_hyperbit_64',
    ramCount: 1,
    gpuId: 'gpu_vorta_9080',
    gpuCount: 1,
    storageId: 'ssd_flashvolt_2tb',
    storageCount: 1,
    psuId: 'psu_voltcore_850',
    psuCount: 1,
    coolingId: 'cool_cryoflow_air',
    networkId: null,
  };
}

function getComponentSpecsLine(part: HardwareComponent, locale: 'es' | 'en'): string[] {
  const specs: string[] = [];
  if (part.formFactor) specs.push(t(`formFactor.${part.formFactor}`, undefined, locale));
  if (part.rackUnits !== undefined && part.rackUnits > 0) specs.push(`${part.rackUnits}U`);
  if (part.socket) specs.push(part.socket);
  if (part.cpuSockets) specs.push(`${part.cpuSockets}× CPU`);
  if (part.memoryType) specs.push(part.memoryType);
  if (part.ramSlots) specs.push(`${part.ramSlots} RAM`);
  if (part.pcieGpuSlots) specs.push(`${part.pcieGpuSlots} PCIe`);
  if (part.maxGpus) specs.push(`max ${part.maxGpus} GPU`);
  if (part.storageBays) specs.push(`${part.storageBays} bay`);
  if (part.psuBays) specs.push(`${part.psuBays} PSU`);
  if (part.ramGb) specs.push(`${part.ramGb} GB`);
  if (part.vramGb) specs.push(`${part.vramGb} GB VRAM`);
  if (part.tflopsFp16) specs.push(`${part.tflopsFp16} TF`);
  if (part.storageTb) specs.push(`${part.storageTb} TB`);
  if (part.readSpeedGbps) specs.push(`${part.readSpeedGbps} GB/s`);
  if (part.psuCapacityWatts) specs.push(`${part.psuCapacityWatts}W`);
  if (part.coolingCapacityWatts) specs.push(`≤${part.coolingCapacityWatts}W`);
  if (part.coolingKind) specs.push(part.coolingKind);
  if (part.bandwidthGbps) specs.push(`${part.bandwidthGbps} Gbps`);
  if (part.integratedNicGbps) specs.push(`NIC ${part.integratedNicGbps}G`);
  if (part.loadWatts > 0) specs.push(`${part.loadWatts}W TDP`);
  return specs;
}

function countSpecParts(spec: ServerBuildSpec): Map<string, number> {
  const map = new Map<string, number>();
  const add = (id: string | null, qty: number) => {
    if (!id || qty <= 0) return;
    map.set(id, (map.get(id) ?? 0) + qty);
  };
  add(spec.chassisId, 1);
  add(spec.motherboardId, 1);
  add(spec.cpuId, spec.cpuCount);
  add(spec.ramId, spec.ramCount);
  add(spec.gpuId, spec.gpuCount);
  add(spec.storageId, spec.storageCount);
  add(spec.psuId, spec.psuCount);
  add(spec.coolingId, 1);
  add(spec.networkId, 1);
  return map;
}

function isSlotStrippable(slot: ComponentSlot, spec: ServerBuildSpec): boolean {
  if (slot === 'network') return Boolean(spec.networkId);
  if (slot === 'gpu') return Boolean(spec.gpuId && spec.gpuCount > 0);
  if (slot === 'cpu') return Boolean(spec.cpuId && spec.cpuCount > 1);
  if (slot === 'ram') return Boolean(spec.ramId && spec.ramCount > 1);
  if (slot === 'storage') return Boolean(spec.storageId && spec.storageCount > 1);
  if (slot === 'psu') return Boolean(spec.psuId && spec.psuCount > 1);
  return false;
}

export function ServerAssemblyModal({
  ServerCutawayCanvas,
  editingServerId: editingServerIdProp,
}: ServerAssemblyModalProps) {
  const game = useGameStore((s) => s.game);
  const closeModal = useGameStore((s) => s.closeModal);
  const dispatchAction = useGameStore((s) => s.dispatchAction);
  const selectedRackId = useGameStore((s) => s.selectedRackId);
  const assemblyTemplateId = useGameStore((s) => s.assemblyTemplateId);
  const storeEditingServerId = useGameStore((s) => s.editingServerId);
  const engines = useGameEngines();

  const resolvedEditingServerId = editingServerIdProp ?? storeEditingServerId;
  const editingServer = resolvedEditingServerId
    ? game.servers.find((s) => s.id === resolvedEditingServerId) ?? null
    : null;
  const isEditMode = Boolean(editingServer);

  const [tab, setTab] = useState<'build' | 'templates'>(
    !isEditMode && assemblyTemplateId ? 'templates' : 'build',
  );
  const [activeSlot, setActiveSlot] = useState<ComponentSlot>('chassis');
  const [spec, setSpec] = useState<ServerBuildSpec>(() => {
    if (editingServer) return { ...editingServer.spec };
    if (assemblyTemplateId) {
      const tpl = game.templates.find((item) => item.id === assemblyTemplateId);
      if (tpl) return { ...tpl.spec };
    }
    return createStarterBuildSpec();
  });
  const [serverName, setServerName] = useState(() =>
    editingServer
      ? editingServer.name
      : `AI-NODE-${String(game.nextIds.server).padStart(3, '0')}`,
  );
  const [saveAsTemplate, setSaveAsTemplate] = useState(false);
  const [templateName, setTemplateName] = useState(() => `Plano-${game.nextIds.template}`);
  const [buyMissingParts, setBuyMissingParts] = useState(true);
  const [assembleQty, setAssembleQty] = useState(1);
  const [hideUnavailable, setHideUnavailable] = useState(false);
  const [targetRackId, setTargetRackId] = useState<string>(() => {
    if (editingServer) return editingServer.rackId;
    if (selectedRackId && game.racks.some((r) => r.id === selectedRackId)) {
      return selectedRackId;
    }
    const activeFacilityRacks = game.racks.filter((r) => r.facilityId === game.activeFacilityId);
    if (activeFacilityRacks.length === 0) return AUTO_FLOOR_TARGET;
    return activeFacilityRacks[0].id;
  });

  useEffect(() => {
    if (editingServer) {
      setSpec({ ...editingServer.spec });
      setServerName(editingServer.name);
      setTargetRackId(editingServer.rackId);
      setTab('build');
      setAssembleQty(1);
      return;
    }
    if (assemblyTemplateId) {
      const tpl = game.templates.find((item) => item.id === assemblyTemplateId);
      if (tpl) {
        setSpec({ ...tpl.spec });
        setTab('templates');
      }
    }
  }, [editingServer?.id, assemblyTemplateId, game.templates]);

  const evalResult = useMemo(() => {
    return engines.compatibility?.evaluateServerBuild(spec) ?? evaluateServerBuildPreview(spec);
  }, [engines.compatibility, spec]);

  const slotStatus = useMemo(() => {
    const map: Record<ComponentSlot, 'ok' | 'warning' | 'error'> = {
      chassis: 'ok',
      motherboard: 'ok',
      cpu: 'ok',
      ram: 'ok',
      gpu: 'ok',
      storage: 'ok',
      psu: 'ok',
      cooling: 'ok',
      network: 'ok',
    };
    for (const issue of evalResult.issues) {
      if (issue.severity === 'error') {
        map[issue.slot] = 'error';
      } else if (map[issue.slot] !== 'error') {
        map[issue.slot] = 'warning';
      }
    }
    return map;
  }, [evalResult.issues]);

  const partsDiff = useMemo(() => {
    const needed = countSpecParts(spec);
    const oldParts = editingServer ? countSpecParts(editingServer.spec) : new Map<string, number>();
    let returnedCount = 0;
    for (const [id, oldQty] of oldParts.entries()) {
      const nextQty = needed.get(id) ?? 0;
      if (oldQty > nextQty) {
        returnedCount += oldQty - nextQty;
      }
    }
    return { returnedCount };
  }, [spec, editingServer]);

  const isAutoFloorTarget = !isEditMode && targetRackId === AUTO_FLOOR_TARGET;
  const selectedRack = isAutoFloorTarget
    ? undefined
    : game.racks.find((r) => r.id === targetRackId);
  const selectedChassis = getComponentById(spec.chassisId);
  const isTowerChassis = selectedChassis?.formFactor === 'TOWER';
  const quantity = isEditMode ? 1 : Math.max(1, assembleQty);

  const targetFacilityId = isEditMode
    ? editingServer?.facilityId ?? game.activeFacilityId
    : isAutoFloorTarget
      ? game.activeFacilityId
      : selectedRack?.facilityId ?? game.activeFacilityId;

  const readiness = useMemo(
    () =>
      evaluateBuildReadiness(game, spec, {
        targetRackId: isEditMode
          ? editingServer?.rackId ?? null
          : isAutoFloorTarget
            ? null
            : selectedRack?.id ?? null,
        targetFacilityId,
        quantity,
        buyMissingParts,
        editServerId: editingServer?.id ?? null,
      }),
    [
      game,
      spec,
      isEditMode,
      editingServer,
      isAutoFloorTarget,
      selectedRack,
      targetFacilityId,
      quantity,
      buyMissingParts,
    ],
  );

  const missingPartsCost = readiness.totalMissingCostEur;
  const inventoryUsedCount = countRecordQty(readiness.partsFromInventory);
  const maxFitInTarget = readiness.maxFitInTarget;
  const slotParts = getComponentsBySlot(activeSlot);
  const activeSpecKey = SLOT_TO_SPEC_KEY[activeSlot];
  const selectedPartId = spec[activeSpecKey] as string | null;
  const countMeta = COUNT_SLOTS[activeSlot];
  const mb = getComponentById(spec.motherboardId);
  const softWarnings = getBuildSoftWarnings(spec, evalResult.stats);
  const liquidIssue = evalResult.issues.find((i) => i.code === 'compat.requiresLiquidCooling');

  const rankedSlotParts = useMemo(() => {
    const ranked = slotParts.map((part) => {
      const partQty = specPartQuantity(spec, part) * quantity;
      const availability = evaluatePartAvailability(game, part, {
        spec,
        quantity: partQty,
        buyMissingParts,
      });
      return { part, availability };
    });
    ranked.sort(
      (a, b) =>
        availabilitySortRank(a.availability.status) - availabilitySortRank(b.availability.status),
    );
    if (!hideUnavailable) return ranked;
    return ranked.filter(
      ({ part, availability }) =>
        availability.status !== 'disabled' || part.id === selectedPartId,
    );
  }, [slotParts, spec, quantity, game, buyMissingParts, hideUnavailable, selectedPartId]);

  useEffect(() => {
    if (isEditMode) return;
    if (maxFitInTarget > 0 && assembleQty > maxFitInTarget) {
      setAssembleQty(maxFitInTarget);
    }
  }, [assembleQty, isEditMode, maxFitInTarget]);

  const handleSelectPart = (partId: string | null) => {
    setSpec((prev) => {
      const next = { ...prev };
      if (activeSlot === 'chassis') next.chassisId = partId;
      if (activeSlot === 'motherboard') next.motherboardId = partId;
      if (activeSlot === 'cpu') {
        next.cpuId = partId;
        if (partId && next.cpuCount < 1) next.cpuCount = 1;
      }
      if (activeSlot === 'ram') {
        next.ramId = partId;
        if (partId && next.ramCount < 1) next.ramCount = 1;
      }
      if (activeSlot === 'gpu') {
        next.gpuId = partId;
        next.gpuCount = partId ? Math.max(1, next.gpuCount) : 0;
      }
      if (activeSlot === 'storage') {
        next.storageId = partId;
        if (partId && next.storageCount < 1) next.storageCount = 1;
      }
      if (activeSlot === 'psu') {
        next.psuId = partId;
        if (partId && next.psuCount < 1) next.psuCount = 1;
      }
      if (activeSlot === 'cooling') next.coolingId = partId;
      if (activeSlot === 'network') next.networkId = partId;
      return next;
    });
  };

  const handleCountDelta = (delta: number) => {
    if (!countMeta) return;
    setSpec((prev) => {
      const maxVal = (() => {
        const board = getComponentById(prev.motherboardId);
        const ch = getComponentById(prev.chassisId);
        if (activeSlot === 'cpu') return board?.cpuSockets ?? 2;
        if (activeSlot === 'ram') return board?.ramSlots ?? 8;
        if (activeSlot === 'gpu') return Math.min(board?.pcieGpuSlots ?? 4, ch?.maxGpus ?? 4);
        if (activeSlot === 'storage') return Math.min(board?.storagePorts ?? 8, ch?.storageBays ?? 8);
        if (activeSlot === 'psu') return ch?.psuBays ?? 2;
        return 4;
      })();
      const current = prev[countMeta.key];
      const nextVal = Math.max(countMeta.min, Math.min(maxVal, current + delta));
      return {
        ...prev,
        [countMeta.key]: nextVal,
      };
    });
  };

  const handleStripSlotFromServer = (slot: ComponentSlot) => {
    if (!editingServer) return;
    const ok = dispatchAction({
      type: 'STRIP_SERVER_PART',
      serverId: editingServer.id,
      slot,
      sellDirectly: false,
    });
    if (ok) {
      setSpec((prev) => {
        const next = { ...prev };
        if (slot === 'network') next.networkId = null;
        if (slot === 'gpu') {
          next.gpuCount = Math.max(0, next.gpuCount - 1);
          if (next.gpuCount === 0) next.gpuId = null;
        }
        if (slot === 'cpu' && next.cpuCount > 1) next.cpuCount -= 1;
        if (slot === 'ram' && next.ramCount > 1) next.ramCount -= 1;
        if (slot === 'storage' && next.storageCount > 1) next.storageCount -= 1;
        if (slot === 'psu' && next.psuCount > 1) next.psuCount -= 1;
        return next;
      });
    }
  };

  const canAssemble =
    evalResult.valid &&
    readiness.ok &&
    (isEditMode || isAutoFloorTarget || Boolean(selectedRack));

  const handleAssemble = () => {
    if (!canAssemble) return;
    if (editingServer) {
      const ok = dispatchAction({
        type: 'MODIFY_SERVER_PARTS',
        serverId: editingServer.id,
        nextSpec: spec,
        buyMissingParts,
      });
      if (ok) {
        closeModal();
      }
      return;
    }

    if (!isAutoFloorTarget && !selectedRack) return;
    const ok = dispatchAction({
      type: 'ASSEMBLE_SERVER',
      name: serverName.trim() || `AI-NODE-${game.nextIds.server}`,
      spec,
      rackId: isAutoFloorTarget ? '' : selectedRack!.id,
      facilityId: isAutoFloorTarget ? game.activeFacilityId : selectedRack!.facilityId,
      autoPlaceOnFloor: isAutoFloorTarget,
      saveAsTemplate,
      templateName: saveAsTemplate ? templateName.trim() || `Plano-${game.nextIds.template}` : undefined,
      buyMissingParts,
      quantity,
    });
    if (ok) {
      setServerName(`AI-NODE-${String(game.nextIds.server + 1).padStart(3, '0')}`);
      closeModal();
    }
  };

  const handleSaveTemplateOnly = () => {
    if (!evalResult.valid) return;
    dispatchAction({
      type: 'SAVE_TEMPLATE',
      name: templateName.trim() || `Plano-${game.nextIds.template}`,
      spec,
    });
  };

  const templateReadiness = (tplSpec: ServerBuildSpec) =>
    evaluateBuildReadiness(game, tplSpec, {
      targetRackId: isAutoFloorTarget ? null : selectedRack?.id ?? null,
      targetFacilityId: isAutoFloorTarget
        ? game.activeFacilityId
        : selectedRack?.facilityId ?? game.activeFacilityId,
      quantity,
      buyMissingParts,
    });

  const handleDuplicateTemplate = (tplId: string) => {
    const tpl = game.templates.find((item) => item.id === tplId);
    if (!tpl) return;
    const ready = templateReadiness(tpl.spec);
    if (!ready.ok) return;
    if (!isAutoFloorTarget && !selectedRack) return;
    const ok = dispatchAction({
      type: 'DUPLICATE_FROM_TEMPLATE',
      templateId: tplId,
      rackId: isAutoFloorTarget ? '' : selectedRack!.id,
      facilityId: isAutoFloorTarget ? game.activeFacilityId : selectedRack!.facilityId,
      autoPlaceOnFloor: isAutoFloorTarget,
      buyMissingParts,
      quantity,
    });
    if (ok) {
      closeModal();
    }
  };

  const rackFitsLabel = (() => {
    if (isAutoFloorTarget) {
      return t(
        'assembly.fitsMax',
        {
          rack: t('assembly.autoPlaceFloor', undefined, game.locale),
          free: maxFitInTarget,
          cap: maxFitInTarget,
          max: maxFitInTarget,
        },
        game.locale,
      );
    }
    if (!selectedRack) return t('common.none', undefined, game.locale);
    const used =
      engines.cluster?.getRackUsedUnits(game, selectedRack.id) ??
      getRackUsedUnitsPreview(game, selectedRack.id);
    const free = Math.max(0, selectedRack.capacityU - used);
    const maxFit = getMaxFitForChassis(
      game,
      selectedRack.id,
      selectedChassis,
      editingServer?.id,
    );
    return t(
      'assembly.fitsMax',
      { rack: selectedRack.label, free, cap: selectedRack.capacityU, max: maxFit },
      game.locale,
    );
  })();

  const quantityStepper = !isEditMode ? (
    <div className="flex flex-wrap items-center gap-1.5">
      <span className="text-[10px] text-dc-muted">{t('assembly.quantity', undefined, game.locale)}</span>
      <div className="flex items-center gap-1 rounded-lg border border-dc-border bg-dc-bg/80 p-0.5">
        <button
          type="button"
          onClick={() => setAssembleQty((q) => Math.max(1, q - 1))}
          className="flex h-6 w-6 items-center justify-center rounded bg-dc-surface text-dc-text hover:bg-dc-active"
          aria-label={t('assembly.quantityMinus', undefined, game.locale)}
        >
          <Minus className="h-3 w-3" />
        </button>
        <span className="w-7 text-center font-mono text-xs font-semibold tabular-nums text-dc-text">
          {quantity}
        </span>
        <button
          type="button"
          onClick={() =>
            setAssembleQty((q) => Math.min(Math.max(1, maxFitInTarget || 1), q + 1))
          }
          className="flex h-6 w-6 items-center justify-center rounded bg-dc-surface text-dc-text hover:bg-dc-active"
          aria-label={t('assembly.quantityPlus', undefined, game.locale)}
        >
          <Plus className="h-3 w-3" />
        </button>
      </div>
      {[1, 2, 4].map((n) => (
        <button
          key={n}
          type="button"
          disabled={maxFitInTarget > 0 && n > maxFitInTarget}
          onClick={() => setAssembleQty(n)}
          className={`rounded border px-1.5 py-0.5 font-mono text-[10px] ${
            quantity === n
              ? 'border-dc-compute bg-dc-compute/20 text-dc-compute'
              : 'border-dc-border bg-dc-surface text-dc-muted hover:text-dc-text'
          } disabled:opacity-40`}
        >
          {t('assembly.qtyChip', { n }, game.locale)}
        </button>
      ))}
      <button
        type="button"
        disabled={maxFitInTarget < 1}
        onClick={() => setAssembleQty(Math.max(1, maxFitInTarget))}
        className="rounded border border-dc-ai/50 bg-dc-ai/15 px-2 py-0.5 text-[10px] font-medium text-dc-ai hover:bg-dc-ai/25 disabled:opacity-40"
      >
        {t('assembly.fillRack', undefined, game.locale)}
      </button>
      <span className="font-mono text-[10px] text-dc-muted">{rackFitsLabel}</span>
    </div>
  ) : null;

  const renderRackOptions = (chassis: HardwareComponent | undefined, qty: number) => (
    <>
      <option
        value={AUTO_FLOOR_TARGET}
        disabled={
          evaluateBuildReadiness(game, spec, {
            targetRackId: null,
            targetFacilityId: game.activeFacilityId,
            quantity: qty,
            buyMissingParts,
          }).maxFitInTarget < qty
        }
      >
        {t('assembly.autoPlaceFloorOption', undefined, game.locale)}
      </option>
      {game.racks.map((rack) => {
        const used =
          engines.cluster?.getRackUsedUnits(game, rack.id) ??
          getRackUsedUnitsPreview(game, rack.id);
        const maxFit = getMaxFitForChassis(game, rack.id, chassis, editingServer?.id);
        const facName = t(getFacilityDefById(rack.facilityId).nameKey, undefined, game.locale);
        return (
          <option key={rack.id} value={rack.id} disabled={maxFit < qty}>
            {isFloorStandRack(rack)
              ? `${t('hardware.floorSpotLabel', undefined, game.locale)} (${rack.label})`
              : rack.label}{' '}
            ({used}/{rack.capacityU}U · {facName})
          </option>
        );
      })}
    </>
  );

  return (
    <ModalShell
      title={
        isEditMode
          ? t('assembly.editTitle', undefined, game.locale)
          : t('assembly.title', undefined, game.locale)
      }
      subtitle={`${formatCurrencyEUR(game.economy.balanceEur, game.locale)} · ${
        isAutoFloorTarget
          ? t('assembly.autoPlaceFloor', undefined, game.locale)
          : selectedRack
            ? isFloorStandRack(selectedRack)
              ? `${t('hardware.floorSpotLabel', undefined, game.locale)} (${selectedRack.label})`
              : selectedRack.label
            : t('common.none', undefined, game.locale)
      }`}
      icon={<Server className="h-4 w-4" />}
      size="full"
      onClose={closeModal}
      headerActions={
        !isEditMode ? (
          <div className="flex items-center gap-1 rounded-lg border border-dc-border bg-dc-bg/80 p-0.5">
            <button
              type="button"
              onClick={() => setTab('build')}
              className={`rounded-md px-2.5 py-1 text-xs font-medium transition ${
                tab === 'build'
                  ? 'bg-dc-compute/20 text-dc-compute'
                  : 'text-dc-muted hover:text-dc-text'
              }`}
            >
              {t('assembly.tab.build', undefined, game.locale)}
            </button>
            <button
              type="button"
              onClick={() => setTab('templates')}
              className={`rounded-md px-2.5 py-1 text-xs font-medium transition ${
                tab === 'templates'
                  ? 'bg-dc-ai/20 text-dc-ai'
                  : 'text-dc-muted hover:text-dc-text'
              }`}
            >
              {t('assembly.tab.templates', undefined, game.locale)} ({game.templates.length})
            </button>
          </div>
        ) : undefined
      }
    >
      {tab === 'templates' && !isEditMode ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-3 rounded-lg border border-dc-border bg-dc-bg/60 p-3">
            <label className="flex items-center gap-2 text-xs text-dc-muted">
              <span>{t('assembly.targetRack', undefined, game.locale)}:</span>
              <select
                value={targetRackId}
                onChange={(e) => setTargetRackId(e.target.value)}
                className="rounded border border-dc-border bg-dc-surface px-2.5 py-1 text-xs text-dc-text outline-none focus:border-dc-compute"
              >
                {renderRackOptions(selectedChassis, quantity)}
              </select>
            </label>
            <label className="flex items-center gap-2 text-xs text-dc-text">
              <input
                type="checkbox"
                checked={buyMissingParts}
                onChange={(e) => setBuyMissingParts(e.target.checked)}
                className="rounded border-dc-border bg-dc-bg accent-dc-compute"
              />
              {t('assembly.buyMissingParts', undefined, game.locale)}
            </label>
            {quantityStepper}
          </div>

          {game.templates.length === 0 ? (
            <div className="rounded-xl border border-dashed border-dc-border bg-dc-bg/40 p-10 text-center text-sm text-dc-muted">
              {t('hardware.noTemplates', undefined, game.locale)}
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
              {game.templates.map((tpl) => {
                const ready = templateReadiness(tpl.spec);
                const tplSoft = getBuildSoftWarnings(tpl.spec, tpl.stats);
                return (
                  <div
                    key={tpl.id}
                    className="flex flex-col justify-between rounded-xl border border-dc-border bg-dc-bg/70 p-4"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="truncate text-sm font-semibold text-dc-text">{tpl.name}</h3>
                        <span className="rounded bg-dc-ai/20 px-1.5 py-0.5 font-mono text-[10px] text-dc-ai">
                          {tpl.stats.rackUnits > 0 ? `${tpl.stats.rackUnits}U` : t('formFactor.TOWER', undefined, game.locale)}
                        </span>
                      </div>
                      <div className="mt-3 grid grid-cols-2 gap-2 font-mono text-[11px]">
                        <div>
                          <span className="block text-[9px] text-dc-muted">TFLOPS</span>
                          <span className="text-dc-compute">{formatNumber(tpl.stats.computeTflops, game.locale, 0)}</span>
                        </div>
                        <div>
                          <span className="block text-[9px] text-dc-muted">VRAM</span>
                          <span className="text-dc-ai">{formatVramGb(tpl.stats.vramGb, game.locale)}</span>
                        </div>
                        <div>
                          <span className="block text-[9px] text-dc-muted">{t('assembly.stat.watts', undefined, game.locale)}</span>
                          <span className="text-dc-energy">{tpl.stats.loadWatts} W</span>
                        </div>
                        <div>
                          <span className="block text-[9px] text-dc-muted">{t('assembly.batchCost', undefined, game.locale)}</span>
                          <span className="text-dc-money">{formatCurrencyEUR(ready.totalMissingCostEur, game.locale)}</span>
                        </div>
                      </div>
                      {!ready.ok && ready.blockingReasonCode && (
                        <p className="mt-2 text-[10px] text-dc-danger">
                          {t(ready.blockingReasonCode, ready.blockingParams, game.locale)}
                        </p>
                      )}
                      {tplSoft.length > 0 && (
                        <p className="mt-1 text-[10px] text-dc-energy">
                          {formatSoftWarningLabel(tplSoft[0], game.locale)}
                        </p>
                      )}
                    </div>
                    <div className="mt-4 flex gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setSpec({ ...tpl.spec });
                          setTab('build');
                        }}
                        className="flex-1 rounded-lg border border-dc-border bg-dc-surface px-2.5 py-1.5 text-xs text-dc-text transition hover:bg-dc-active"
                      >
                        {tr('assembly.loadIntoBuilder', 'Cargar', 'Load', undefined, game.locale)}
                      </button>
                      <button
                        type="button"
                        disabled={!ready.ok || (!isAutoFloorTarget && !selectedRack)}
                        onClick={() => handleDuplicateTemplate(tpl.id)}
                        className="flex flex-1 items-center justify-center gap-1 rounded-lg bg-dc-money/90 px-2.5 py-1.5 text-xs font-semibold text-dc-bg transition hover:bg-dc-money disabled:opacity-40"
                      >
                        <Copy className="h-3.5 w-3.5" />
                        <span>
                          {quantity > 1
                            ? t('assembly.bulkDuplicate', { n: quantity }, game.locale)
                            : t('assembly.duplicateButton', undefined, game.locale)}
                        </span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
            <div className="space-y-1 lg:col-span-3">
              {COMPONENT_SLOTS.map((slot) => {
                const status = slotStatus[slot];
                const isSelected = activeSlot === slot;
                const partId = spec[SLOT_TO_SPEC_KEY[slot]] as string | null;
                const part = getComponentById(partId);
                const cMeta = COUNT_SLOTS[slot];
                const qty = cMeta ? spec[cMeta.key] : 1;
                const canStripHere = Boolean(
                  editingServer && isSlotStrippable(slot, editingServer.spec),
                );

                return (
                  <div
                    key={slot}
                    className={`flex w-full items-center gap-1 rounded-lg border px-2.5 py-1.5 transition ${
                      isSelected
                        ? 'border-dc-compute bg-dc-active text-dc-text'
                        : 'border-dc-border bg-dc-bg/65 text-dc-muted hover:border-dc-compute/40 hover:text-dc-text'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setActiveSlot(slot)}
                      className="flex min-w-0 flex-1 items-center justify-between gap-2 text-left"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-semibold leading-tight text-dc-text">
                          {t(`slot.${slot}`, undefined, game.locale)}
                        </div>
                        <div className="truncate font-mono text-[10px] text-dc-muted">
                          {part
                            ? `${qty > 1 ? `${qty}× ` : ''}${part.brand} ${part.name}`
                            : slot === 'network'
                              ? t(
                                  'assembly.integratedNic',
                                  { gbps: mb?.integratedNicGbps ?? 1 },
                                  game.locale,
                                )
                              : t('common.none', undefined, game.locale)}
                        </div>
                      </div>
                      {status === 'error' ? (
                        <XCircle className="h-4 w-4 shrink-0 text-dc-danger" />
                      ) : status === 'warning' ? (
                        <AlertTriangle className="h-4 w-4 shrink-0 text-dc-energy" />
                      ) : (
                        <CheckCircle2 className="h-4 w-4 shrink-0 text-dc-money" />
                      )}
                    </button>
                    {canStripHere && (
                      <button
                        type="button"
                        onClick={() => handleStripSlotFromServer(slot)}
                        title={t('hardware.stripPartTooltip', undefined, game.locale)}
                        className="flex shrink-0 items-center gap-0.5 rounded border border-dc-energy/50 bg-dc-energy/15 px-1.5 py-0.5 text-[9px] font-semibold text-dc-energy transition hover:bg-dc-energy/25"
                      >
                        <Trash2 className="h-2.5 w-2.5" />
                        <span>{t('hardware.stripPart', undefined, game.locale)}</span>
                      </button>
                    )}
                  </div>
                );
              })}
            </div>

            <div className="flex flex-col gap-3 lg:col-span-5">
              <div className="overflow-hidden rounded-xl border border-dc-border bg-dc-bg/85 p-3">
                <div className="mb-2 flex items-center justify-between text-[11px] font-mono text-dc-muted">
                  <span className="flex items-center gap-1.5">
                    <Cpu className="h-3.5 w-3.5 text-dc-compute" />
                    {tr('assembly.cutawayView', 'Vista cenital del chasis', 'Top-down chassis view', undefined, game.locale)}
                  </span>
                  <span className={evalResult.valid ? 'text-dc-money' : 'text-dc-danger'}>
                    {evalResult.valid
                      ? 'OK'
                      : `${evalResult.issues.filter((i) => i.severity === 'error').length} ERR`}
                  </span>
                </div>
                <div className="h-[268px] w-full overflow-hidden rounded-lg border border-dc-border/60 bg-[#080C18]">
                  <ServerCutawayCanvas
                    spec={spec}
                    stats={evalResult.stats}
                    valid={evalResult.valid}
                    activeSlot={SLOT_TO_SPEC_KEY[activeSlot]}
                    onSlotSelect={(slot) => setActiveSlot(slot)}
                    temperatureC={evalResult.stats.estimatedLoadTempC}
                    className="h-full w-full border-0"
                  />
                </div>
              </div>

              <div className="rounded-xl border border-dc-border bg-dc-bg/70 p-3">
                <div className="mb-2 text-xs font-semibold text-dc-text">
                  {t('assembly.compatibility', undefined, game.locale)}
                </div>
                {evalResult.issues.length === 0 ? (
                  <div className="flex items-center gap-2 rounded-lg border border-dc-money/40 bg-dc-money/10 px-3 py-2 text-xs text-dc-money">
                    <CheckCircle2 className="h-4 w-4 shrink-0" />
                    <span>{t('assembly.compatibleOk', undefined, game.locale)}</span>
                  </div>
                ) : (
                  <ul className="max-h-36 space-y-1.5 overflow-y-auto">
                    {evalResult.issues.map((issue, idx) => (
                      <li
                        key={`${issue.code}_${idx}`}
                        className={`flex items-start gap-2 rounded-md border px-2.5 py-1.5 text-xs ${
                          issue.severity === 'error'
                            ? 'border-dc-danger/40 bg-dc-danger/10 text-dc-danger'
                            : 'border-dc-energy/40 bg-dc-energy/10 text-dc-energy'
                        }`}
                      >
                        {issue.severity === 'error' ? (
                          <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        ) : (
                          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        )}
                        <span>{t(issue.code, issue.params, game.locale)}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>

            <div className="flex flex-col gap-2.5 lg:col-span-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-semibold text-dc-text">
                  {t(`slot.${activeSlot}`, undefined, game.locale)}
                </h3>
                <div className="flex items-center gap-2">
                  <label className="flex items-center gap-1 text-[10px] text-dc-muted">
                    <input
                      type="checkbox"
                      checked={hideUnavailable}
                      onChange={(e) => setHideUnavailable(e.target.checked)}
                      className="rounded border-dc-border bg-dc-bg accent-dc-compute"
                    />
                    {t('availability.hideUnavailable', undefined, game.locale)}
                  </label>
                  {countMeta && selectedPartId && (
                    <div className="flex items-center gap-1 rounded-lg border border-dc-border bg-dc-bg/80 p-0.5">
                      <span className="px-1.5 text-[10px] text-dc-muted">
                        {t('assembly.quantity', undefined, game.locale)}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleCountDelta(-1)}
                        className="flex h-6 w-6 items-center justify-center rounded bg-dc-surface text-dc-text hover:bg-dc-active"
                      >
                        <Minus className="h-3 w-3" />
                      </button>
                      <span className="w-6 text-center font-mono text-xs font-semibold tabular-nums text-dc-text">
                        {spec[countMeta.key]}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleCountDelta(1)}
                        className="flex h-6 w-6 items-center justify-center rounded bg-dc-surface text-dc-text hover:bg-dc-active"
                      >
                        <Plus className="h-3 w-3" />
                      </button>
                    </div>
                  )}
                </div>
              </div>

              <div className="max-h-[340px] space-y-1.5 overflow-y-auto pr-1">
                {activeSlot === 'network' && (
                  <button
                    type="button"
                    onClick={() => handleSelectPart(null)}
                    className={`w-full rounded-lg border p-2.5 text-left transition ${
                      selectedPartId === null
                        ? 'border-dc-compute bg-dc-compute/15 text-dc-text'
                        : 'border-dc-border bg-dc-bg/70 text-dc-muted hover:bg-dc-active'
                    }`}
                  >
                    <div className="flex items-center justify-between text-xs font-medium text-dc-text">
                      <span>
                        {t(
                          'assembly.integratedNic',
                          { gbps: mb?.integratedNicGbps ?? 1 },
                          game.locale,
                        )}
                      </span>
                      <span className="font-mono text-dc-money">{t('common.free', undefined, game.locale)}</span>
                    </div>
                  </button>
                )}

                {rankedSlotParts.map(({ part, availability }) => {
                  const selected = selectedPartId === part.id;
                  const disabled = availability.status === 'disabled';
                  const chips = getComponentSpecsLine(part, game.locale);

                  return (
                    <button
                      key={part.id}
                      type="button"
                      disabled={disabled && !selected}
                      onClick={() => {
                        if (disabled) return;
                        handleSelectPart(part.id);
                      }}
                      className={`w-full rounded-lg border p-2.5 text-left transition ${
                        disabled
                          ? 'cursor-not-allowed border-dc-border/50 bg-dc-bg/40 opacity-50 grayscale-[40%]'
                          : selected
                            ? 'border-dc-compute bg-dc-compute/15 text-dc-text ring-1 ring-dc-compute/40'
                            : availability.status === 'warning'
                              ? 'border-dc-energy/40 bg-dc-energy/10 text-dc-text'
                              : 'border-dc-border bg-dc-bg/70 text-dc-text hover:border-dc-compute/40 hover:bg-dc-active/70'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-[10px] font-mono uppercase text-dc-muted">
                            {part.brand} · {t('common.tier', { tier: part.tier }, game.locale)}
                          </div>
                          <div className="truncate text-xs font-semibold text-dc-text">
                            {part.name}
                          </div>
                        </div>
                        <div className="shrink-0 text-right font-mono">
                          <div className="text-xs font-semibold text-dc-money">
                            {formatCurrencyEUR(availability.effectivePriceEur, game.locale)}
                          </div>
                          <div className="text-[10px] text-dc-muted">
                            {t('common.stock', { count: availability.ownedQty }, game.locale)}
                          </div>
                        </div>
                      </div>
                      <div className="mt-1.5 flex flex-wrap gap-1">
                        {chips.map((chip) => (
                          <span
                            key={chip}
                            className="rounded border border-dc-border/80 bg-dc-surface px-1.5 py-0.5 font-mono text-[10px] text-dc-muted"
                          >
                            {chip}
                          </span>
                        ))}
                        {availability.reasons.map((reason, idx) => (
                          <span
                            key={`${reason.code}_${idx}`}
                            className={`rounded border px-1.5 py-0.5 font-mono text-[10px] ${
                              availability.status === 'warning'
                                ? 'border-dc-energy/50 bg-dc-energy/15 text-dc-energy'
                                : 'border-dc-danger/40 bg-dc-danger/10 text-dc-danger'
                            }`}
                          >
                            {formatAvailabilityReason(reason, game.locale)}
                          </span>
                        ))}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="flex flex-col gap-3 rounded-xl border border-dc-border bg-dc-bg/85 p-3.5">
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
              <div className="rounded-lg border border-dc-border/80 bg-dc-surface/80 px-3 py-2">
                <span className="block text-[10px] text-dc-muted">
                  {t('assembly.stat.watts', undefined, game.locale)}
                </span>
                <span className="font-mono text-sm font-semibold tabular-nums text-dc-energy">
                  {evalResult.stats.loadWatts} W
                  {!isEditMode && quantity > 1
                    ? ` · ${t('assembly.powerDelta', { watts: evalResult.stats.loadWatts * quantity }, game.locale)}`
                    : ''}
                </span>
              </div>
              <div className="rounded-lg border border-dc-border/80 bg-dc-surface/80 px-3 py-2">
                <span className="block text-[10px] text-dc-muted">
                  {t('assembly.stat.temp', undefined, game.locale)}
                </span>
                <span
                  className={`font-mono text-sm font-semibold tabular-nums ${
                    evalResult.stats.estimatedLoadTempC > 95
                      ? 'text-dc-danger'
                      : evalResult.stats.estimatedLoadTempC > 80
                        ? 'text-dc-energy'
                        : 'text-dc-money'
                  }`}
                >
                  {formatTempC(evalResult.stats.estimatedLoadTempC, game.locale)}
                </span>
              </div>
              <div className="rounded-lg border border-dc-border/80 bg-dc-surface/80 px-3 py-2">
                <span className="block text-[10px] text-dc-muted">
                  {t('assembly.stat.tflops', undefined, game.locale)}
                </span>
                <span className="font-mono text-sm font-semibold tabular-nums text-dc-compute">
                  {formatTflops(evalResult.stats.computeTflops, game.locale)}
                </span>
              </div>
              <div className="rounded-lg border border-dc-border/80 bg-dc-surface/80 px-3 py-2">
                <span className="block text-[10px] text-dc-muted">
                  {t('assembly.stat.vram', undefined, game.locale)}
                </span>
                <span className="font-mono text-sm font-semibold tabular-nums text-dc-ai">
                  {formatVramGb(evalResult.stats.vramGb, game.locale)}
                </span>
              </div>
              <div className="col-span-2 rounded-lg border border-dc-border/80 bg-dc-surface/80 px-3 py-2 sm:col-span-1">
                <span className="block text-[10px] text-dc-muted">
                  {quantity > 1
                    ? t('assembly.batchCost', undefined, game.locale)
                    : t('assembly.stat.cost', undefined, game.locale)}
                </span>
                <span className="font-mono text-sm font-semibold tabular-nums text-dc-money">
                  {formatCurrencyEUR(missingPartsCost, game.locale)}
                </span>
                <span className="block font-mono text-[10px] text-dc-muted">
                  {t('assembly.inventoryDeduction', { count: inventoryUsedCount }, game.locale)}
                </span>
              </div>
            </div>

            {(softWarnings.length > 0 || liquidIssue) && (
              <div className="flex flex-wrap gap-1.5">
                {softWarnings.map((warning) => (
                  <span
                    key={warning.code}
                    className="rounded border border-dc-energy/40 bg-dc-energy/10 px-2 py-1 text-[10px] text-dc-energy"
                  >
                    {formatSoftWarningLabel(warning, game.locale)}
                  </span>
                ))}
                {liquidIssue && (
                  <span className="rounded border border-dc-danger/40 bg-dc-danger/10 px-2 py-1 text-[10px] text-dc-danger">
                    {t('compat.requiresLiquidCooling', undefined, game.locale)}
                  </span>
                )}
              </div>
            )}

            {!readiness.ok && readiness.blockingReasonCode && (
              <p className="text-[11px] text-dc-danger">
                {t(readiness.blockingReasonCode, readiness.blockingParams, game.locale)}
              </p>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2.5">
                {!isEditMode && (
                  <>
                    <input
                      type="text"
                      value={serverName}
                      onChange={(e) => setServerName(e.target.value)}
                      placeholder={t('assembly.serverName', undefined, game.locale)}
                      className="w-40 rounded-lg border border-dc-border bg-dc-surface px-2.5 py-1.5 text-xs text-dc-text outline-none focus:border-dc-compute"
                    />
                    <select
                      value={targetRackId}
                      onChange={(e) => setTargetRackId(e.target.value)}
                      className="rounded-lg border border-dc-border bg-dc-surface px-2.5 py-1.5 text-xs text-dc-text outline-none focus:border-dc-compute"
                    >
                      {renderRackOptions(selectedChassis, quantity)}
                    </select>
                    {quantityStepper}
                    <label className="flex items-center gap-1.5 text-xs text-dc-muted">
                      <input
                        type="checkbox"
                        checked={saveAsTemplate}
                        onChange={(e) => setSaveAsTemplate(e.target.checked)}
                        className="rounded border-dc-border bg-dc-bg accent-dc-ai"
                      />
                      <span>{t('assembly.saveAsTemplate', undefined, game.locale)}</span>
                    </label>
                    {saveAsTemplate && (
                      <input
                        type="text"
                        value={templateName}
                        onChange={(e) => setTemplateName(e.target.value)}
                        placeholder={t('assembly.templateName', undefined, game.locale)}
                        className="w-36 rounded-lg border border-dc-ai/50 bg-dc-surface px-2.5 py-1.5 text-xs text-dc-text outline-none focus:border-dc-ai"
                      />
                    )}
                  </>
                )}

                {isEditMode && partsDiff.returnedCount > 0 && (
                  <span className="rounded-md border border-dc-money/40 bg-dc-money/10 px-2 py-1 font-mono text-[11px] text-dc-money">
                    {t(
                      'assembly.partsReturnedCount',
                      { count: partsDiff.returnedCount },
                      game.locale,
                    )}
                  </span>
                )}

                <label className="flex items-center gap-1.5 text-xs text-dc-muted">
                  <input
                    type="checkbox"
                    checked={buyMissingParts}
                    onChange={(e) => setBuyMissingParts(e.target.checked)}
                    className="rounded border-dc-border bg-dc-bg accent-dc-compute"
                  />
                  <span>
                    {isEditMode
                      ? `${t('assembly.netCost', undefined, game.locale)}:`
                      : t('assembly.buyMissingParts', undefined, game.locale)}{' '}
                    ({formatCurrencyEUR(missingPartsCost, game.locale)})
                  </span>
                </label>

                <span className="rounded border border-dc-border/80 bg-dc-surface/70 px-2 py-1 text-[10px] text-dc-muted">
                  {isTowerChassis
                    ? t('assembly.towerPlacementNote', undefined, game.locale)
                    : t('assembly.rackPlacementNote', undefined, game.locale)}
                </span>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={!evalResult.valid}
                  onClick={handleSaveTemplateOnly}
                  className="flex items-center gap-1.5 rounded-lg border border-dc-ai/50 bg-dc-ai/15 px-3 py-2 text-xs font-medium text-dc-ai transition hover:bg-dc-ai/25 disabled:opacity-40"
                >
                  <Save className="h-3.5 w-3.5" />
                  <span>{t('assembly.saveAsTemplate', undefined, game.locale)}</span>
                </button>
                <button
                  type="button"
                  disabled={!canAssemble}
                  onClick={handleAssemble}
                  className="flex items-center gap-1.5 rounded-lg bg-dc-money px-4 py-2 text-xs font-semibold text-dc-bg transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <Server className="h-3.5 w-3.5" />
                  <span>
                    {isEditMode
                      ? t('assembly.saveChanges', undefined, game.locale)
                      : quantity > 1
                        ? t('assembly.bulkAssemble', { n: quantity }, game.locale)
                        : t('assembly.assembleButton', undefined, game.locale)}
                  </span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </ModalShell>
  );
}
