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
import {
  COMPONENT_SLOTS,
  type ComponentSlot,
  type HardwareComponent,
  type ServerBuildSpec,
} from '@/sim/types';
import { useGameEngines, useGameStore } from '../store/GameStoreContext';
import { tr } from '../utils/i18nHelper';
import {
  evaluateServerBuildPreview,
  getRackUsedUnitsPreview,
} from '../utils/simHelpers';
import { ModalShell } from './ModalShell';

interface ServerAssemblyModalProps {
  ServerCutawayCanvas: ComponentType<ServerCutawayCanvasProps>;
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
  if (part.bandwidthGbps) specs.push(`${part.bandwidthGbps} Gbps`);
  if (part.integratedNicGbps) specs.push(`NIC ${part.integratedNicGbps}G`);
  if (part.loadWatts > 0) specs.push(`${part.loadWatts}W TDP`);
  return specs;
}

export function ServerAssemblyModal({ ServerCutawayCanvas }: ServerAssemblyModalProps) {
  const game = useGameStore((s) => s.game);
  const closeModal = useGameStore((s) => s.closeModal);
  const dispatchAction = useGameStore((s) => s.dispatchAction);
  const selectedRackId = useGameStore((s) => s.selectedRackId);
  const assemblyTemplateId = useGameStore((s) => s.assemblyTemplateId);
  const engines = useGameEngines();

  const [tab, setTab] = useState<'build' | 'templates'>(
    assemblyTemplateId ? 'templates' : 'build',
  );
  const [activeSlot, setActiveSlot] = useState<ComponentSlot>('chassis');
  const [spec, setSpec] = useState<ServerBuildSpec>(() => {
    if (assemblyTemplateId) {
      const tpl = game.templates.find((item) => item.id === assemblyTemplateId);
      if (tpl) return { ...tpl.spec };
    }
    return createStarterBuildSpec();
  });
  const [serverName, setServerName] = useState(() => `AI-NODE-${String(game.nextIds.server).padStart(3, '0')}`);
  const [saveAsTemplate, setSaveAsTemplate] = useState(false);
  const [templateName, setTemplateName] = useState(() => `Plano-${game.nextIds.template}`);
  const [buyMissingParts, setBuyMissingParts] = useState(true);
  const [targetRackId, setTargetRackId] = useState<string>(() => {
    if (selectedRackId && game.racks.some((r) => r.id === selectedRackId)) {
      return selectedRackId;
    }
    return (
      game.racks.find((r) => r.facilityId === game.activeFacilityId)?.id ??
      game.racks[0]?.id ??
      ''
    );
  });

  useEffect(() => {
    if (assemblyTemplateId) {
      const tpl = game.templates.find((item) => item.id === assemblyTemplateId);
      if (tpl) {
        setSpec({ ...tpl.spec });
        setTab('templates');
      }
    }
  }, [assemblyTemplateId, game.templates]);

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

  const missingPartsCost = useMemo(() => {
    const needed = new Map<string, number>();
    const add = (id: string | null, qty: number) => {
      if (!id || qty <= 0) return;
      needed.set(id, (needed.get(id) ?? 0) + qty);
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

    let total = 0;
    for (const [id, qty] of needed.entries()) {
      const owned = game.inventory[id] ?? 0;
      const missing = Math.max(0, qty - owned);
      if (missing > 0) {
        const part = getComponentById(id);
        total += (part?.priceEur ?? 0) * missing;
      }
    }
    return total;
  }, [spec, game.inventory]);

  const selectedRack = game.racks.find((r) => r.id === targetRackId);
  const slotParts = getComponentsBySlot(activeSlot);
  const activeSpecKey = SLOT_TO_SPEC_KEY[activeSlot];
  const selectedPartId = spec[activeSpecKey] as string | null;
  const countMeta = COUNT_SLOTS[activeSlot];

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
        const mb = getComponentById(prev.motherboardId);
        const ch = getComponentById(prev.chassisId);
        if (activeSlot === 'cpu') return mb?.cpuSockets ?? 2;
        if (activeSlot === 'ram') return mb?.ramSlots ?? 8;
        if (activeSlot === 'gpu') return Math.min(mb?.pcieGpuSlots ?? 4, ch?.maxGpus ?? 4);
        if (activeSlot === 'storage') return Math.min(mb?.storagePorts ?? 8, ch?.storageBays ?? 8);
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

  const handleAssemble = () => {
    if (!selectedRack || !evalResult.valid) return;
    const ok = dispatchAction({
      type: 'ASSEMBLE_SERVER',
      name: serverName.trim() || `AI-NODE-${game.nextIds.server}`,
      spec,
      rackId: selectedRack.id,
      facilityId: selectedRack.facilityId,
      saveAsTemplate,
      templateName: saveAsTemplate ? templateName.trim() || `Plano-${game.nextIds.template}` : undefined,
      buyMissingParts,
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

  const handleDuplicateTemplate = (tplId: string) => {
    if (!selectedRack) return;
    const ok = dispatchAction({
      type: 'DUPLICATE_FROM_TEMPLATE',
      templateId: tplId,
      rackId: selectedRack.id,
      facilityId: selectedRack.facilityId,
      buyMissingParts,
    });
    if (ok) {
      closeModal();
    }
  };

  const canAfford = !buyMissingParts || game.economy.balanceEur >= missingPartsCost;
  const mb = getComponentById(spec.motherboardId);

  return (
    <ModalShell
      title={t('assembly.title', undefined, game.locale)}
      subtitle={`${formatCurrencyEUR(game.economy.balanceEur, game.locale)} · ${
        selectedRack ? selectedRack.label : t('common.none', undefined, game.locale)
      }`}
      icon={<Server className="h-4 w-4" />}
      size="full"
      onClose={closeModal}
      headerActions={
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
      }
    >
      {tab === 'templates' ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-3 rounded-lg border border-dc-border bg-dc-bg/60 p-3">
            <label className="flex items-center gap-2 text-xs text-dc-muted">
              <span>{t('assembly.targetRack', undefined, game.locale)}:</span>
              <select
                value={targetRackId}
                onChange={(e) => setTargetRackId(e.target.value)}
                className="rounded border border-dc-border bg-dc-surface px-2.5 py-1 text-xs text-dc-text outline-none focus:border-dc-compute"
              >
                {game.racks.map((rack) => {
                  const used =
                    engines.cluster?.getRackUsedUnits(game, rack.id) ??
                    getRackUsedUnitsPreview(game, rack.id);
                  const facName = t(getFacilityDefById(rack.facilityId).nameKey, undefined, game.locale);
                  return (
                    <option key={rack.id} value={rack.id}>
                      {rack.label} ({used}/{rack.capacityU}U · {facName})
                    </option>
                  );
                })}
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
          </div>

          {game.templates.length === 0 ? (
            <div className="rounded-xl border border-dashed border-dc-border bg-dc-bg/40 p-10 text-center text-sm text-dc-muted">
              {t('hardware.noTemplates', undefined, game.locale)}
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
              {game.templates.map((tpl) => (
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
                        <span className="block text-[9px] text-dc-muted">{t('assembly.stat.cost', undefined, game.locale)}</span>
                        <span className="text-dc-money">{formatCurrencyEUR(tpl.stats.buildCostEur, game.locale)}</span>
                      </div>
                    </div>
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
                      disabled={!selectedRack}
                      onClick={() => handleDuplicateTemplate(tpl.id)}
                      className="flex flex-1 items-center justify-center gap-1 rounded-lg bg-dc-money/90 px-2.5 py-1.5 text-xs font-semibold text-dc-bg transition hover:bg-dc-money disabled:opacity-40"
                    >
                      <Copy className="h-3.5 w-3.5" />
                      <span>{t('assembly.duplicateButton', undefined, game.locale)}</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
            {/* Column 1: 9-step list */}
            <div className="space-y-1 lg:col-span-3">
              {COMPONENT_SLOTS.map((slot) => {
                const status = slotStatus[slot];
                const isSelected = activeSlot === slot;
                const partId = spec[SLOT_TO_SPEC_KEY[slot]] as string | null;
                const part = getComponentById(partId);
                const cMeta = COUNT_SLOTS[slot];
                const qty = cMeta ? spec[cMeta.key] : 1;

                return (
                  <button
                    key={slot}
                    type="button"
                    onClick={() => setActiveSlot(slot)}
                    className={`flex w-full items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-left transition ${
                      isSelected
                        ? 'border-dc-compute bg-dc-active text-dc-text'
                        : 'border-dc-border bg-dc-bg/65 text-dc-muted hover:border-dc-compute/40 hover:text-dc-text'
                    }`}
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
                );
              })}
            </div>

            {/* Column 2: Interactive 2D cutaway canvas + live compatibility */}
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

              {/* Live compatibility checklist */}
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

            {/* Column 3: Component picker */}
            <div className="flex flex-col gap-2.5 lg:col-span-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-semibold text-dc-text">
                  {t(`slot.${activeSlot}`, undefined, game.locale)}
                </h3>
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

                {slotParts.map((part) => {
                  const selected = selectedPartId === part.id;
                  const stock = game.inventory[part.id] ?? 0;
                  const chips = getComponentSpecsLine(part, game.locale);

                  return (
                    <button
                      key={part.id}
                      type="button"
                      onClick={() => handleSelectPart(part.id)}
                      className={`w-full rounded-lg border p-2.5 text-left transition ${
                        selected
                          ? 'border-dc-compute bg-dc-compute/15 text-dc-text ring-1 ring-dc-compute/40'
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
                            {formatCurrencyEUR(part.priceEur, game.locale)}
                          </div>
                          <div className="text-[10px] text-dc-muted">
                            {t('common.stock', { count: stock }, game.locale)}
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
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Footer stats + actions */}
          <div className="flex flex-col gap-3 rounded-xl border border-dc-border bg-dc-bg/85 p-3.5">
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
              <div className="rounded-lg border border-dc-border/80 bg-dc-surface/80 px-3 py-2">
                <span className="block text-[10px] text-dc-muted">
                  {t('assembly.stat.watts', undefined, game.locale)}
                </span>
                <span className="font-mono text-sm font-semibold tabular-nums text-dc-energy">
                  {evalResult.stats.loadWatts} W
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
                  {t('assembly.stat.cost', undefined, game.locale)}
                </span>
                <span className="font-mono text-sm font-semibold tabular-nums text-dc-money">
                  {formatCurrencyEUR(evalResult.stats.buildCostEur, game.locale)}
                </span>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2.5">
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
                  {game.racks.map((rack) => {
                    const used =
                      engines.cluster?.getRackUsedUnits(game, rack.id) ??
                      getRackUsedUnitsPreview(game, rack.id);
                    return (
                      <option key={rack.id} value={rack.id}>
                        {rack.label} ({used}/{rack.capacityU}U)
                      </option>
                    );
                  })}
                </select>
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
                <label className="flex items-center gap-1.5 text-xs text-dc-muted">
                  <input
                    type="checkbox"
                    checked={buyMissingParts}
                    onChange={(e) => setBuyMissingParts(e.target.checked)}
                    className="rounded border-dc-border bg-dc-bg accent-dc-compute"
                  />
                  <span>
                    {t('assembly.buyMissingParts', undefined, game.locale)} (
                    {formatCurrencyEUR(missingPartsCost, game.locale)})
                  </span>
                </label>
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
                  disabled={!evalResult.valid || !selectedRack || !canAfford}
                  onClick={handleAssemble}
                  className="flex items-center gap-1.5 rounded-lg bg-dc-money px-4 py-2 text-xs font-semibold text-dc-bg transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <Server className="h-3.5 w-3.5" />
                  <span>{t('assembly.assembleButton', undefined, game.locale)}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </ModalShell>
  );
}
