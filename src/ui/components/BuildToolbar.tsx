import { useMemo, useState } from 'react';
import {
  Armchair,
  Box,
  Copy,
  Fan,
  LayoutGrid,
  MousePointer2,
  Move,
  RotateCw,
  Server,
  SquareDot,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import { PLACEABLE_OBJECTS, getPlaceableById } from '@/data';
import { formatCurrencyEUR, formatPowerKw, t } from '@/i18n';
import { computeCloneRackQuote } from '@/sim/availability';
import { hasResearch, isObjectUnlockedByResearch } from '@/sim/research';
import type { GridRotation, PlaceableObjectDef, PlaceableObjectType } from '@/sim/types';
import { useGameStore } from '../store/GameStoreContext';
import { tr } from '../utils/i18nHelper';
import { isRackObjectType } from '../utils/simHelpers';

type CategoryFilter = 'all' | PlaceableObjectDef['category'];

function nextRotation(rot: GridRotation): GridRotation {
  if (rot === 0) return 90;
  if (rot === 90) return 180;
  if (rot === 180) return 270;
  return 0;
}

function getObjectIcon(obj: PlaceableObjectDef) {
  if (obj.id === 'floor_stand') return SquareDot;
  if (obj.id === 'sofa_rug') return Armchair;
  if (obj.id === 'cardboard_boxes') return Box;
  if (obj.id === 'founder_desk') return LayoutGrid;
  if (obj.category === 'cooling') return Fan;
  if (obj.category === 'power') return Zap;
  if (obj.category === 'decor') return LayoutGrid;
  return Server;
}

export function BuildToolbar() {
  const game = useGameStore((s) => s.game);
  const buildTool = useGameStore((s) => s.buildTool);
  const selectedBuildObject = useGameStore((s) => s.selectedBuildObject);
  const buildRotation = useGameStore((s) => s.buildRotation);
  const selectedGridItemId = useGameStore((s) => s.selectedGridItemId);
  const movingItemId = useGameStore((s) => s.movingItemId);
  const cloningRackId = useGameStore((s) => s.cloningRackId);
  const cloneCopyInference = useGameStore((s) => s.cloneCopyInference);

  const setBuildMode = useGameStore((s) => s.setBuildMode);
  const setBuildTool = useGameStore((s) => s.setBuildTool);
  const setSelectedBuildObject = useGameStore((s) => s.setSelectedBuildObject);
  const setMovingItemId = useGameStore((s) => s.setMovingItemId);
  const rotateBuildObject = useGameStore((s) => s.rotateBuildObject);
  const dispatchAction = useGameStore((s) => s.dispatchAction);
  const startCloningRack = useGameStore((s) => s.startCloningRack);
  const cancelCloningRack = useGameStore((s) => s.cancelCloningRack);
  const setCloneCopyInference = useGameStore((s) => s.setCloneCopyInference);

  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>('all');
  const [confirmRemoveId, setConfirmRemoveId] = useState<string | null>(null);

  const facilityId = game.activeFacilityId;
  const facility = game.facilities[facilityId];

  const selectedItem = selectedGridItemId
    ? facility?.gridItems.find((g) => g.id === selectedGridItemId) ?? null
    : null;
  const selectedItemDef = selectedItem
    ? getPlaceableById(selectedItem.objectType as PlaceableObjectType)
    : undefined;
  const selectedItemRefund = selectedItemDef
    ? Math.round(selectedItemDef.priceEur * game.economy.hardwareResaleFactor * 100) / 100
    : 0;
  const isSelectedFree = !selectedItemDef || selectedItemDef.priceEur === 0;
  const selectedRackId = selectedItem?.rackId ?? null;
  const canCloneSelected = Boolean(
    selectedRackId && selectedItem && isRackObjectType(selectedItem.objectType),
  );
  const showSelectedActionBar =
    Boolean(selectedItem && !selectedItem.fixed && !movingItemId && !cloningRackId);

  const cloneQuote = useMemo(() => {
    if (!cloningRackId) return null;
    return computeCloneRackQuote(game, cloningRackId, facilityId, true);
  }, [cloningRackId, game, facilityId]);

  const activeRotationDisplay: GridRotation =
    movingItemId || buildTool === 'place' || Boolean(cloningRackId)
      ? buildRotation
      : selectedItem
        ? selectedItem.rotation
        : buildRotation;

  const handleRotateButton = () => {
    if (movingItemId || buildTool === 'place' || cloningRackId) {
      rotateBuildObject();
      return;
    }
    if (selectedItem && !selectedItem.fixed) {
      dispatchAction({
        type: 'ROTATE_OBJECT',
        facilityId,
        itemId: selectedItem.id,
        rotation: nextRotation(selectedItem.rotation),
      });
      return;
    }
    rotateBuildObject();
  };

  const handleRemoveSelected = () => {
    if (!selectedItem || selectedItem.fixed) return;
    if (isSelectedFree || confirmRemoveId === selectedItem.id) {
      dispatchAction({
        type: 'REMOVE_OBJECT',
        facilityId,
        itemId: selectedItem.id,
      });
      setConfirmRemoveId(null);
      return;
    }
    setConfirmRemoveId(selectedItem.id);
  };

  const filteredObjects =
    categoryFilter === 'all'
      ? PLACEABLE_OBJECTS
      : PLACEABLE_OBJECTS.filter((obj) => obj.category === categoryFilter);

  const categoryTabs: Array<{ id: CategoryFilter; label: string }> = [
    { id: 'all', label: tr('hardware.filterAll', 'Todo', 'All', undefined, game.locale) },
    { id: 'rack', label: t('build.racksCategory', undefined, game.locale) },
    { id: 'cooling', label: t('build.coolingCategory', undefined, game.locale) },
    { id: 'power', label: t('build.powerCategory', undefined, game.locale) },
    { id: 'decor', label: t('build.decorCategory', undefined, game.locale) },
  ];

  return (
    <div className="pointer-events-auto mx-auto flex max-w-[96vw] flex-col gap-2 rounded-xl border border-dc-energy/50 bg-dc-surface/95 p-2.5 shadow-2xl shadow-black/60 backdrop-blur-md">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-dc-border pb-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="rounded bg-dc-energy/20 px-2 py-0.5 text-[11px] font-semibold text-dc-energy">
            {t('build.title', undefined, game.locale)}
          </span>
          <button
            type="button"
            onClick={() => setBuildTool('select')}
            className={`flex items-center gap-1 rounded-md border px-2 py-1 text-xs transition ${
              buildTool === 'select' && !movingItemId && !cloningRackId
                ? 'border-dc-compute/60 bg-dc-compute/20 text-dc-compute'
                : 'border-dc-border bg-dc-bg/60 text-dc-muted hover:text-dc-text'
            }`}
          >
            <MousePointer2 className="h-3.5 w-3.5" />
            <span>{t('build.selectTool', undefined, game.locale)}</span>
          </button>
          <button
            type="button"
            onClick={() => setBuildTool('move')}
            className={`flex items-center gap-1 rounded-md border px-2 py-1 text-xs transition ${
              buildTool === 'move' || Boolean(movingItemId)
                ? 'border-dc-ai/60 bg-dc-ai/20 text-dc-ai'
                : 'border-dc-border bg-dc-bg/60 text-dc-muted hover:text-dc-text'
            }`}
            title={t('build.moveHint', undefined, game.locale)}
          >
            <Move className="h-3.5 w-3.5" />
            <span>{t('build.moveTool', undefined, game.locale)}</span>
          </button>
          <button
            type="button"
            onClick={() => setBuildTool('demolish')}
            className={`flex items-center gap-1 rounded-md border px-2 py-1 text-xs transition ${
              buildTool === 'demolish'
                ? 'border-dc-danger/60 bg-dc-danger/20 text-dc-danger'
                : 'border-dc-border bg-dc-bg/60 text-dc-muted hover:text-dc-text'
            }`}
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>{t('build.demolishTool', undefined, game.locale)}</span>
          </button>
          <button
            type="button"
            onClick={handleRotateButton}
            className="flex items-center gap-1 rounded-md border border-dc-border bg-dc-bg/60 px-2 py-1 text-xs text-dc-text transition hover:bg-dc-active"
            title={t('build.rotateHint', undefined, game.locale)}
          >
            <RotateCw className="h-3.5 w-3.5 text-dc-compute" />
            <span className="font-mono tabular-nums">{activeRotationDisplay}°</span>
            <span className="hidden text-[10px] text-dc-muted sm:inline">(R)</span>
          </button>
        </div>

        <div className="flex items-center gap-1.5">
          <div className="hidden items-center gap-0.5 rounded-md border border-dc-border bg-dc-bg/60 p-0.5 md:flex">
            {categoryTabs.map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => setCategoryFilter(cat.id)}
                className={`rounded px-2 py-0.5 text-[10px] font-medium transition ${
                  categoryFilter === cat.id
                    ? 'bg-dc-active text-dc-text'
                    : 'text-dc-muted hover:text-dc-text'
                }`}
              >
                {cat.label}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => {
              cancelCloningRack();
              setBuildMode(false);
            }}
            className="flex items-center gap-1 rounded-md border border-dc-border bg-dc-bg/60 px-2 py-1 text-xs text-dc-muted transition hover:border-dc-danger/50 hover:text-dc-text"
          >
            <X className="h-3.5 w-3.5" />
            <span>{t('build.exit', undefined, game.locale)}</span>
          </button>
        </div>
      </div>

      <div className="flex items-center gap-1 overflow-x-auto md:hidden">
        {categoryTabs.map((cat) => (
          <button
            key={cat.id}
            type="button"
            onClick={() => setCategoryFilter(cat.id)}
            className={`shrink-0 rounded-md border px-2 py-0.5 text-[10px] font-medium transition ${
              categoryFilter === cat.id
                ? 'border-dc-compute/50 bg-dc-compute/15 text-dc-compute'
                : 'border-dc-border bg-dc-bg/60 text-dc-muted hover:text-dc-text'
            }`}
          >
            {cat.label}
          </button>
        ))}
      </div>

      {cloningRackId && cloneQuote && (
        <div className="flex flex-col gap-2 rounded-lg border border-dc-ai/50 bg-dc-ai/10 px-3 py-2 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-dc-ai">
              <Copy className="h-3.5 w-3.5 shrink-0" />
              <span className="font-semibold">{t('clone.title', undefined, game.locale)}</span>
              <span className="rounded bg-dc-ai/20 px-1.5 py-0.5 font-mono text-[10px]">
                {t('clone.hudServers', { n: cloneQuote.serverCount }, game.locale)}
              </span>
            </div>
            <span className="text-[10px] text-dc-muted">
              {t('clone.stampHint', undefined, game.locale)}
            </span>
          </div>
          <div className="grid grid-cols-2 gap-1.5 font-mono text-[10px] sm:grid-cols-3 lg:grid-cols-6">
            <span>{t('clone.frameCost', { eur: formatCurrencyEUR(cloneQuote.frameCostEur, game.locale) }, game.locale)}</span>
            <span>{t('clone.serverCount', { n: cloneQuote.serverCount }, game.locale)}</span>
            <span>{t('clone.inventoryReused', { count: cloneQuote.partsFromInventory }, game.locale)}</span>
            <span>{t('clone.missingParts', { eur: formatCurrencyEUR(cloneQuote.missingPartsCostEur, game.locale) }, game.locale)}</span>
            <span className="font-semibold text-dc-money">
              {t('clone.totalCost', { eur: formatCurrencyEUR(cloneQuote.totalCostEur, game.locale) }, game.locale)}
            </span>
            <span className="text-dc-energy">
              {t('clone.powerDelta', { watts: cloneQuote.totalPowerWatts }, game.locale)}
            </span>
          </div>
          {cloneQuote.hasInferenceServers && (
            <label className="flex items-center gap-1.5 text-[11px] text-dc-text">
              <input
                type="checkbox"
                checked={cloneCopyInference}
                onChange={(e) => setCloneCopyInference(e.target.checked)}
                className="rounded border-dc-border bg-dc-bg accent-dc-ai"
              />
              {t('clone.copyInference', undefined, game.locale)}
            </label>
          )}
          {!cloneQuote.ok && cloneQuote.blockingReasonCode && (
            <p className="text-[11px] text-dc-danger">
              {t(cloneQuote.blockingReasonCode, undefined, game.locale)}
            </p>
          )}
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={rotateBuildObject}
              className="flex items-center gap-1 rounded border border-dc-compute/50 bg-dc-compute/15 px-2 py-0.5 text-[11px] font-medium text-dc-compute hover:bg-dc-compute/25"
            >
              <RotateCw className="h-3 w-3" />
              <span>{t('clone.rotateHint', undefined, game.locale)}</span>
            </button>
            <button
              type="button"
              onClick={() => cancelCloningRack()}
              className="rounded border border-dc-border bg-dc-bg/80 px-2 py-0.5 text-[11px] text-dc-muted hover:text-dc-text"
            >
              {t('clone.cancel', undefined, game.locale)}
            </button>
          </div>
        </div>
      )}

      {movingItemId && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-dc-ai/50 bg-dc-ai/10 px-3 py-1.5 text-xs">
          <div className="flex items-center gap-2 text-dc-ai">
            <Move className="h-3.5 w-3.5 shrink-0" />
            <span className="font-semibold">
              {t('build.movingItem', undefined, game.locale)}
            </span>
            <span className="hidden text-dc-text/75 sm:inline">
              — {t('build.moveHint', undefined, game.locale)}
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={rotateBuildObject}
              className="flex items-center gap-1 rounded border border-dc-compute/50 bg-dc-compute/15 px-2 py-0.5 text-[11px] font-medium text-dc-compute hover:bg-dc-compute/25"
            >
              <RotateCw className="h-3 w-3" />
              <span>{t('build.rotateSelected', undefined, game.locale)}</span>
            </button>
            <button
              type="button"
              onClick={() => setMovingItemId(null)}
              className="rounded border border-dc-border bg-dc-bg/80 px-2 py-0.5 text-[11px] text-dc-muted hover:text-dc-text"
            >
              {t('build.cancelMove', undefined, game.locale)}
            </button>
          </div>
        </div>
      )}

      {showSelectedActionBar && selectedItem && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-dc-compute/50 bg-dc-compute/10 px-3 py-1.5 text-xs">
          <div className="flex min-w-0 items-center gap-2">
            <span className="rounded bg-dc-compute/20 px-1.5 py-0.5 text-[10px] font-medium text-dc-compute">
              {t('build.selectedObject', undefined, game.locale)}
            </span>
            <span className="truncate font-semibold text-dc-text">
              {selectedItemDef
                ? t(selectedItemDef.nameKey, undefined, game.locale)
                : selectedItem.objectType}
            </span>
            <span className="font-mono text-[10px] text-dc-muted">
              {selectedItem.rotation}°
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {canCloneSelected && selectedRackId && (
              <button
                type="button"
                onClick={() => startCloningRack(selectedRackId)}
                className="flex items-center gap-1 rounded-md border border-dc-ai/50 bg-dc-ai/15 px-2.5 py-1 text-[11px] font-medium text-dc-ai transition hover:bg-dc-ai/25"
              >
                <Copy className="h-3 w-3" />
                <span>{t('build.cloneRackTool', undefined, game.locale)}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setConfirmRemoveId(null);
                setMovingItemId(selectedItem.id);
              }}
              className="flex items-center gap-1 rounded-md border border-dc-ai/50 bg-dc-ai/15 px-2.5 py-1 text-[11px] font-medium text-dc-ai transition hover:bg-dc-ai/25"
            >
              <Move className="h-3 w-3" />
              <span>{t('build.moveTool', undefined, game.locale)}</span>
            </button>
            <button
              type="button"
              onClick={() =>
                dispatchAction({
                  type: 'ROTATE_OBJECT',
                  facilityId,
                  itemId: selectedItem.id,
                  rotation: nextRotation(selectedItem.rotation),
                })
              }
              className="flex items-center gap-1 rounded-md border border-dc-compute/50 bg-dc-compute/15 px-2.5 py-1 text-[11px] font-medium text-dc-compute transition hover:bg-dc-compute/25"
            >
              <RotateCw className="h-3 w-3" />
              <span>{t('build.rotateSelected', undefined, game.locale)}</span>
            </button>

            {confirmRemoveId === selectedItem.id && !isSelectedFree ? (
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setConfirmRemoveId(null)}
                  className="rounded border border-dc-border bg-dc-bg/80 px-2 py-1 text-[10px] text-dc-muted hover:text-dc-text"
                >
                  {t('common.cancel', undefined, game.locale)}
                </button>
                <button
                  type="button"
                  onClick={handleRemoveSelected}
                  className="flex items-center gap-1 rounded bg-dc-danger px-2.5 py-1 text-[11px] font-semibold text-white hover:brightness-110"
                >
                  <Trash2 className="h-3 w-3" />
                  <span>
                    {t('common.confirm', undefined, game.locale)} (
                    {t(
                      'build.refundTag',
                      { amount: formatCurrencyEUR(selectedItemRefund, game.locale) },
                      game.locale,
                    )}
                    )
                  </span>
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={handleRemoveSelected}
                className="flex items-center gap-1 rounded-md border border-dc-danger/50 bg-dc-danger/15 px-2.5 py-1 text-[11px] font-medium text-dc-danger transition hover:bg-dc-danger/25"
              >
                <Trash2 className="h-3 w-3" />
                <span>
                  {isSelectedFree
                    ? t('build.freeRefund', undefined, game.locale)
                    : `${t('build.sellOrRemove', undefined, game.locale)} (${t(
                        'build.refundTag',
                        { amount: formatCurrencyEUR(selectedItemRefund, game.locale) },
                        game.locale,
                      )})`}
                </span>
              </button>
            )}
          </div>
        </div>
      )}

      <div className="flex items-stretch gap-2 overflow-x-auto pb-0.5">
        {filteredObjects.map((obj) => {
          const allowed = obj.allowedFacilityIds.includes(facilityId);
          const researchLocked =
            Boolean(obj.requiresResearchId && !hasResearch(game, obj.requiresResearchId)) ||
            !isObjectUnlockedByResearch(game, obj.id);
          const affordable = game.economy.balanceEur >= obj.priceEur;
          const locked = !allowed || researchLocked;
          const active =
            buildTool === 'place' && !movingItemId && !cloningRackId && selectedBuildObject === obj.id;
          const Icon = getObjectIcon(obj);
          const iconColor =
            obj.category === 'cooling'
              ? 'text-dc-compute'
              : obj.category === 'power'
                ? 'text-dc-energy'
                : obj.category === 'decor'
                  ? 'text-dc-muted'
                  : obj.id === 'floor_stand'
                    ? 'text-dc-money'
                    : 'text-dc-ai';
          const researchName = obj.requiresResearchId
            ? t(`research.${obj.requiresResearchId}.name`, undefined, game.locale)
            : '';

          return (
            <button
              key={obj.id}
              type="button"
              disabled={locked}
              onClick={() => {
                if (locked) return;
                cancelCloningRack();
                setSelectedBuildObject(obj.id);
              }}
              title={t(obj.descriptionKey, undefined, game.locale)}
              className={`flex min-w-[138px] shrink-0 flex-col gap-1 rounded-lg border p-2 text-left transition ${
                locked
                  ? 'cursor-not-allowed border-dc-border/40 bg-dc-bg/30 opacity-45 grayscale-[40%]'
                  : active
                    ? 'border-dc-compute bg-dc-compute/15 text-dc-text ring-1 ring-dc-compute/40'
                    : 'border-dc-border bg-dc-bg/70 text-dc-text hover:border-dc-compute/40 hover:bg-dc-active/80'
              }`}
            >
              <div className="flex items-center justify-between gap-1">
                <Icon className={`h-3.5 w-3.5 ${iconColor}`} />
                <span className="font-mono text-[10px] text-dc-muted">
                  {obj.width}×{obj.height}
                </span>
              </div>
              <span className="truncate text-xs font-medium">
                {t(obj.nameKey, undefined, game.locale)}
              </span>
              <div className="flex items-center justify-between gap-1 font-mono text-[10px]">
                <span
                  className={
                    obj.priceEur === 0
                      ? 'text-dc-money'
                      : affordable
                        ? 'text-dc-money'
                        : 'text-dc-danger'
                  }
                >
                  {obj.priceEur === 0
                    ? t('common.free', undefined, game.locale)
                    : formatCurrencyEUR(obj.priceEur, game.locale)}
                </span>
                {obj.capacityU !== undefined && (
                  <span className="text-dc-ai">
                    {obj.id === 'floor_stand'
                      ? `${t('hardware.floorSpotLabel', undefined, game.locale)} · ${t('build.rackTag', { units: obj.capacityU }, game.locale)}`
                      : t('build.rackTag', { units: obj.capacityU }, game.locale)}
                  </span>
                )}
                {obj.coolingCapacityKw !== undefined && (
                  <span className="text-dc-compute">
                    {t('build.coolingTag', { kw: obj.coolingCapacityKw }, game.locale)}
                  </span>
                )}
                {obj.category === 'decor' && (
                  <span className="text-dc-muted">
                    {t('build.decorCategory', undefined, game.locale)}
                  </span>
                )}
              </div>
              {researchLocked && (
                <span className="rounded border border-dc-danger/40 bg-dc-danger/10 px-1 py-0.5 font-mono text-[9px] text-dc-danger">
                  {t('build.lockedResearch', { name: researchName || t('common.locked', undefined, game.locale) }, game.locale)}
                </span>
              )}
              {!allowed && (
                <span className="rounded border border-dc-border/60 bg-dc-surface px-1 py-0.5 font-mono text-[9px] text-dc-muted">
                  {t('error.objectNotAllowed', undefined, game.locale)}
                </span>
              )}
              {!affordable && obj.priceEur > 0 && !locked && (
                <span className="font-mono text-[9px] text-dc-danger">
                  {t('availability.needMore', {
                    eur: formatCurrencyEUR(obj.priceEur - game.economy.balanceEur, game.locale),
                  }, game.locale)}
                </span>
              )}
              {obj.powerDrawKw !== undefined && (
                <span className="font-mono text-[9px] text-dc-energy">
                  {formatPowerKw(obj.powerDrawKw, game.locale)}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
