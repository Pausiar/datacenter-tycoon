import {
  ArrowUpRight,
  BatteryCharging,
  Building2,
  Flame,
  Layers,
  Lock,
  Zap,
  ZapOff,
} from 'lucide-react';
import { FACILITY_DEFINITIONS, getFacilityDefById } from '@/data';
import { formatCurrencyEUR, formatPowerKw, formatPue, t } from '@/i18n';
import { useGameStore } from '../store/GameStoreContext';
import type { OverlayMode } from '../store/useGameStore';
import { tr } from '../utils/i18nHelper';
import { FACILITY_ROOM_SHORT_KEY } from '../utils/simHelpers';

export function FacilityCard() {
  const game = useGameStore((s) => s.game);
  const overlayMode = useGameStore((s) => s.overlayMode);
  const setOverlayMode = useGameStore((s) => s.setOverlayMode);
  const openModal = useGameStore((s) => s.openModal);
  const switchFacility = useGameStore((s) => s.switchFacility);

  const facility = game.facilities[game.activeFacilityId];
  const def = getFacilityDefById(game.activeFacilityId);
  const tel = facility.telemetry;
  const coolingUtil =
    tel.coolingCapacityKw > 0 ? Math.min(100, (tel.heatInputKw / tel.coolingCapacityKw) * 100) : 0;
  const naveUnlocked = game.facilities['nave-b1']?.unlocked ?? false;
  const officeUnlocked = game.facilities['office-c']?.unlocked ?? false;
  const metroUnlocked = game.facilities['metro-dc']?.unlocked ?? false;
  const campusUnlocked = game.facilities['campus-hq']?.unlocked ?? false;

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

  const expandLabel = !naveUnlocked
    ? t('facilityCard.expand', undefined, game.locale)
    : !officeUnlocked
      ? t('facilityCard.expandOfficeC', undefined, game.locale)
      : !metroUnlocked
        ? t(
            'facilities.unlockMetroDc',
            { cost: formatCurrencyEUR(getFacilityDefById('metro-dc').purchaseCostEur, game.locale) },
            game.locale,
          )
        : !campusUnlocked
          ? t(
              'facilities.unlockCampusHq',
              { cost: formatCurrencyEUR(getFacilityDefById('campus-hq').purchaseCostEur, game.locale) },
              game.locale,
            )
          : t('facilities.title', undefined, game.locale);

  return (
    <div className="pointer-events-auto w-72 rounded-xl border border-dc-border bg-dc-surface/92 p-3 shadow-xl shadow-black/40 backdrop-blur-md">
      {/* Quick multi-room switcher */}
      <div
        className="mb-2.5 grid grid-cols-5 gap-1 rounded-lg border border-dc-border bg-dc-bg/85 p-0.5"
        aria-label={t('facilities.quickSwitch', undefined, game.locale)}
      >
        {FACILITY_DEFINITIONS.map((roomDef) => {
          const room = game.facilities[roomDef.id];
          if (!room) return null;
          const isCurrent = game.activeFacilityId === roomDef.id;
          const outage = room.telemetry.powerOutageActive;
          return (
            <button
              key={roomDef.id}
              type="button"
              onClick={() => (room.unlocked ? switchFacility(roomDef.id) : openModal('facilities'))}
              title={t(roomDef.nameKey, undefined, game.locale)}
              className={`flex items-center justify-center gap-1 rounded px-1.5 py-1 text-[10px] font-medium transition ${
                isCurrent
                  ? 'bg-dc-compute/25 text-dc-compute ring-1 ring-dc-compute/40'
                  : room.unlocked
                    ? 'text-dc-muted hover:bg-dc-active hover:text-dc-text'
                    : 'text-dc-muted/55 hover:bg-dc-active/60 hover:text-dc-muted'
              }`}
            >
              {!room.unlocked && <Lock className="h-2.5 w-2.5 shrink-0" />}
              {outage && <ZapOff className="h-2.5 w-2.5 shrink-0 text-dc-danger" />}
              <span className="truncate">{t(FACILITY_ROOM_SHORT_KEY[roomDef.id], undefined, game.locale)}</span>
            </button>
          );
        })}
      </div>

      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-dc-border bg-dc-active text-dc-compute">
            <Building2 className="h-3.5 w-3.5" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <h3 className="truncate text-xs font-semibold text-dc-text">
                {t(def.nameKey, undefined, game.locale)}
              </h3>
              {tel.powerOutageActive && (
                <span className="inline-flex shrink-0 animate-pulse items-center gap-0.5 rounded bg-dc-danger/25 px-1.5 py-0.5 text-[9px] font-bold text-dc-danger">
                  <ZapOff className="h-2.5 w-2.5" />
                  !
                </span>
              )}
            </div>
            <p className="font-mono text-[10px] text-dc-muted">
              {t('common.tier', { tier: def.tier }, game.locale)} ·{' '}
              {t('facilityCard.area', { sqm: def.areaSqm }, game.locale)} ·{' '}
              {t(
                'facilityCard.rent',
                { rent: formatCurrencyEUR(def.monthlyRentEur, game.locale) },
                game.locale,
              )}
            </p>
            <p className="font-mono text-[10px] text-dc-compute">
              {t('facilities.connectivityGbps', { gbps: def.connectivityGbps }, game.locale)}
              {' · '}
              {def.passiveCoolingKw} kW
              {' · +'}
              {def.maxContractsBonus}
            </p>
          </div>
        </div>
      </div>

      {tel.fiberThrottled && (
        <div className="mt-2 flex items-center gap-1.5 rounded-md border border-dc-energy/60 bg-dc-energy/15 px-2 py-1 text-[10px] font-semibold text-dc-energy">
          <span>
            {t('facilities.fiberThrottled', undefined, game.locale)} ·{' '}
            {t(
              'facilities.fiberUtilization',
              { pct: Math.round(tel.fiberUtilizationPct ?? 0) },
              game.locale,
            )}
          </span>
        </div>
      )}

      {tel.powerOutageActive && (
        <div className="mt-2 flex items-center gap-1.5 rounded-md border border-dc-danger/60 bg-dc-danger/15 px-2 py-1 text-[10px] font-semibold text-dc-danger">
          <ZapOff className="h-3.5 w-3.5 shrink-0" />
          <span>{t('facilities.powerOutage', undefined, game.locale)}</span>
        </div>
      )}

      <div className="mt-2.5 grid grid-cols-3 gap-1.5 font-mono text-[11px]">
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
        <div
          className="rounded-md border border-dc-border/70 bg-dc-bg/65 px-2 py-1"
          title={
            tel.upsBackupKw > 0
              ? t('facilities.upsAutonomy', { hours: Math.round(tel.upsAutonomyHours) }, game.locale)
              : t('facilities.upsNone', undefined, game.locale)
          }
        >
          <span className="flex items-center gap-0.5 text-[9px] uppercase text-dc-muted">
            <BatteryCharging className="h-2.5 w-2.5" />
            UPS
          </span>
          <span
            className={`font-semibold tabular-nums ${
              tel.upsBackupKw > 0 ? 'text-dc-money' : 'text-dc-muted'
            }`}
          >
            {tel.upsBackupKw > 0 ? `${Math.round(tel.upsBackupKw)}kW` : '0kW'}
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
          <div className="flex justify-between">
            <span>UPS</span>
            <span>
              {formatPowerKw(tel.upsBackupKw, game.locale)} ({Math.round(tel.upsAutonomyHours)}h)
            </span>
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
        <span className="truncate">{expandLabel}</span>
        <ArrowUpRight className="h-3.5 w-3.5 shrink-0" />
      </button>
    </div>
  );
}
