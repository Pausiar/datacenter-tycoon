import { ArrowUpRight, Building2, Flame, Layers, Zap } from 'lucide-react';
import { getFacilityDefById } from '@/data';
import { formatCurrencyEUR, formatPowerKw, formatPue, t } from '@/i18n';
import { useGameStore } from '../store/GameStoreContext';
import type { OverlayMode } from '../store/useGameStore';
import { tr } from '../utils/i18nHelper';

export function FacilityCard() {
  const game = useGameStore((s) => s.game);
  const overlayMode = useGameStore((s) => s.overlayMode);
  const setOverlayMode = useGameStore((s) => s.setOverlayMode);
  const openModal = useGameStore((s) => s.openModal);

  const facility = game.facilities[game.activeFacilityId];
  const def = getFacilityDefById(game.activeFacilityId);
  const tel = facility.telemetry;
  const coolingUtil =
    tel.coolingCapacityKw > 0 ? Math.min(100, (tel.heatInputKw / tel.coolingCapacityKw) * 100) : 0;
  const naveUnlocked = game.facilities['nave-b1'].unlocked;

  const overlays: Array<{ id: OverlayMode; label: string; icon: typeof Layers }> = [
    {
      id: 'none',
      label: tr('overlay.normal', 'Normal', 'Normal', undefined, game.locale),
      icon: Layers,
    },
    {
      id: 'thermal',
      label: tr('overlay.thermal', 'Térmico', 'Thermal', undefined, game.locale),
      icon: Flame,
    },
    {
      id: 'power',
      label: tr('overlay.power', 'Energía', 'Power', undefined, game.locale),
      icon: Zap,
    },
  ];

  return (
    <div className="pointer-events-auto w-64 rounded-xl border border-dc-border bg-dc-surface/92 p-3 shadow-xl shadow-black/40 backdrop-blur-md">
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-dc-border bg-dc-active text-dc-compute">
            <Building2 className="h-3.5 w-3.5" />
          </div>
          <div className="min-w-0">
            <h3 className="truncate text-xs font-semibold text-dc-text">
              {t(def.nameKey, undefined, game.locale)}
            </h3>
            <p className="font-mono text-[10px] text-dc-muted">
              {t('facilityCard.area', { sqm: def.areaSqm }, game.locale)} ·{' '}
              {t(
                'facilityCard.rent',
                { rent: formatCurrencyEUR(def.monthlyRentEur, game.locale) },
                game.locale,
              )}
            </p>
          </div>
        </div>
      </div>

      <div className="mt-2.5 grid grid-cols-2 gap-1.5 font-mono text-[11px]">
        <div className="rounded-md border border-dc-border/70 bg-dc-bg/65 px-2 py-1">
          <span className="block text-[9px] uppercase text-dc-muted">{t('hud.pue', undefined, game.locale)}</span>
          <span className="font-semibold tabular-nums text-dc-compute">
            {formatPue(tel.pue, game.locale)}
          </span>
        </div>
        <div className="rounded-md border border-dc-border/70 bg-dc-bg/65 px-2 py-1">
          <span className="block text-[9px] uppercase text-dc-muted">
            {tr('facilityCard.coolingLoad', 'Carga frío', 'Cooling', undefined, game.locale)}
          </span>
          <span
            className={`font-semibold tabular-nums ${
              coolingUtil > 90
                ? 'text-dc-danger'
                : coolingUtil > 70
                  ? 'text-dc-energy'
                  : 'text-dc-money'
            }`}
          >
            {Math.round(coolingUtil)}%
          </span>
        </div>
      </div>

      {overlayMode === 'power' && (
        <div className="mt-2 rounded-md border border-dc-energy/40 bg-dc-energy/10 px-2 py-1.5 font-mono text-[10px] text-dc-energy">
          <div className="flex justify-between">
            <span>IT</span>
            <span>{formatPowerKw(tel.itPowerKw, game.locale)}</span>
          </div>
          <div className="flex justify-between">
            <span>HVAC</span>
            <span>{formatPowerKw(tel.hvacPowerKw, game.locale)}</span>
          </div>
          <div className="flex justify-between border-t border-dc-energy/30 pt-0.5 font-semibold">
            <span>{t('hud.power', undefined, game.locale)}</span>
            <span>
              {formatPowerKw(tel.totalPowerKw, game.locale)} /{' '}
              {formatPowerKw(facility.maxPowerKw, game.locale)}
            </span>
          </div>
        </div>
      )}

      {/* Overlay switcher */}
      <div className="mt-2.5 grid grid-cols-3 gap-1 rounded-lg border border-dc-border bg-dc-bg/80 p-0.5">
        {overlays.map(({ id, label, icon: Icon }) => {
          const active = overlayMode === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => setOverlayMode(id)}
              className={`flex items-center justify-center gap-1 rounded px-1.5 py-1 text-[10px] font-medium transition ${
                active
                  ? id === 'thermal'
                    ? 'bg-dc-danger/25 text-dc-danger'
                    : id === 'power'
                      ? 'bg-dc-energy/25 text-dc-energy'
                      : 'bg-dc-active text-dc-text'
                  : 'text-dc-muted hover:text-dc-text'
              }`}
            >
              <Icon className="h-3 w-3" />
              <span className="truncate">{label}</span>
            </button>
          );
        })}
      </div>

      <button
        type="button"
        onClick={() => openModal('facilities')}
        className="mt-2 flex w-full items-center justify-center gap-1 rounded-lg border border-dc-compute/40 bg-dc-compute/10 px-2 py-1.5 text-[11px] font-medium text-dc-compute transition hover:bg-dc-compute/20"
      >
        <span>
          {naveUnlocked
            ? t('facilities.title', undefined, game.locale)
            : tr('facilityCard.expand', 'Ampliar a Nave B-1', 'Expand to Hall B-1', undefined, game.locale)}
        </span>
        <ArrowUpRight className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}
