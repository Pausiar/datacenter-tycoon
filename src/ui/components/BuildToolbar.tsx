import { RotateCw, Trash2, X, MousePointer2, Fan, Server } from 'lucide-react';
import { PLACEABLE_OBJECTS } from '@/data';
import { formatCurrencyEUR, formatPowerKw, t } from '@/i18n';
import { useGameStore } from '../store/GameStoreContext';

export function BuildToolbar() {
  const game = useGameStore((s) => s.game);
  const buildTool = useGameStore((s) => s.buildTool);
  const selectedBuildObject = useGameStore((s) => s.selectedBuildObject);
  const buildRotation = useGameStore((s) => s.buildRotation);
  const setBuildMode = useGameStore((s) => s.setBuildMode);
  const setBuildTool = useGameStore((s) => s.setBuildTool);
  const setSelectedBuildObject = useGameStore((s) => s.setSelectedBuildObject);
  const rotateBuildObject = useGameStore((s) => s.rotateBuildObject);

  const facilityId = game.activeFacilityId;

  return (
    <div className="pointer-events-auto mx-auto flex max-w-[96vw] flex-col gap-2 rounded-xl border border-dc-energy/50 bg-dc-surface/95 p-2.5 shadow-2xl shadow-black/60 backdrop-blur-md">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-dc-border pb-2">
        <div className="flex items-center gap-1.5">
          <span className="rounded bg-dc-energy/20 px-2 py-0.5 text-[11px] font-semibold text-dc-energy">
            {t('build.title', undefined, game.locale)}
          </span>
          <button
            type="button"
            onClick={() => setBuildTool('select')}
            className={`flex items-center gap-1 rounded-md border px-2 py-1 text-xs transition ${
              buildTool === 'select'
                ? 'border-dc-compute/60 bg-dc-compute/20 text-dc-compute'
                : 'border-dc-border bg-dc-bg/60 text-dc-muted hover:text-dc-text'
            }`}
          >
            <MousePointer2 className="h-3.5 w-3.5" />
            <span>{t('build.selectTool', undefined, game.locale)}</span>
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
            onClick={rotateBuildObject}
            className="flex items-center gap-1 rounded-md border border-dc-border bg-dc-bg/60 px-2 py-1 text-xs text-dc-text transition hover:bg-dc-active"
            title={t('build.rotateHint', undefined, game.locale)}
          >
            <RotateCw className="h-3.5 w-3.5 text-dc-compute" />
            <span className="font-mono">{buildRotation}°</span>
            <span className="hidden text-[10px] text-dc-muted sm:inline">(R)</span>
          </button>
        </div>

        <button
          type="button"
          onClick={() => setBuildMode(false)}
          className="flex items-center gap-1 rounded-md border border-dc-border bg-dc-bg/60 px-2 py-1 text-xs text-dc-muted transition hover:border-dc-danger/50 hover:text-dc-text"
        >
          <X className="h-3.5 w-3.5" />
          <span>{t('build.exit', undefined, game.locale)}</span>
        </button>
      </div>

      <div className="flex items-stretch gap-2 overflow-x-auto pb-0.5">
        {PLACEABLE_OBJECTS.map((obj) => {
          const allowed = obj.allowedFacilityIds.includes(facilityId);
          const affordable = game.economy.balanceEur >= obj.priceEur;
          const active = buildTool === 'place' && selectedBuildObject === obj.id;
          const Icon = obj.category === 'cooling' ? Fan : Server;

          return (
            <button
              key={obj.id}
              type="button"
              disabled={!allowed}
              onClick={() => setSelectedBuildObject(obj.id)}
              title={t(obj.descriptionKey, undefined, game.locale)}
              className={`flex min-w-[138px] shrink-0 flex-col gap-1 rounded-lg border p-2 text-left transition ${
                !allowed
                  ? 'cursor-not-allowed border-dc-border/40 bg-dc-bg/30 opacity-45'
                  : active
                    ? 'border-dc-compute bg-dc-compute/15 text-dc-text ring-1 ring-dc-compute/40'
                    : 'border-dc-border bg-dc-bg/70 text-dc-text hover:border-dc-compute/40 hover:bg-dc-active/80'
              }`}
            >
              <div className="flex items-center justify-between gap-1">
                <Icon
                  className={`h-3.5 w-3.5 ${
                    obj.category === 'cooling' ? 'text-dc-compute' : 'text-dc-ai'
                  }`}
                />
                <span className="font-mono text-[10px] text-dc-muted">
                  {obj.width}×{obj.height}
                </span>
              </div>
              <span className="truncate text-xs font-medium">
                {t(obj.nameKey, undefined, game.locale)}
              </span>
              <div className="flex items-center justify-between gap-1 font-mono text-[10px]">
                <span className={affordable ? 'text-dc-money' : 'text-dc-danger'}>
                  {formatCurrencyEUR(obj.priceEur, game.locale)}
                </span>
                {obj.capacityU !== undefined && (
                  <span className="text-dc-ai">
                    {t('build.rackTag', { units: obj.capacityU }, game.locale)}
                  </span>
                )}
                {obj.coolingCapacityKw !== undefined && (
                  <span className="text-dc-compute">
                    {t('build.coolingTag', { kw: obj.coolingCapacityKw }, game.locale)}
                  </span>
                )}
              </div>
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
