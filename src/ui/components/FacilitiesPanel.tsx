import {
  BatteryCharging,
  Building2,
  CheckCircle2,
  Lock,
  Thermometer,
  Users,
  Zap,
  ZapOff,
} from 'lucide-react';
import { FACILITY_DEFINITIONS } from '@/data';
import {
  formatCurrencyEUR,
  formatPowerKw,
  formatPue,
  formatTempC,
  t,
} from '@/i18n';
import { useGameStore } from '../store/GameStoreContext';
import { tr } from '../utils/i18nHelper';
import { FACILITY_ROOM_SHORT_KEY } from '../utils/simHelpers';
import { ModalShell } from './ModalShell';
import { StatBar } from './StatBar';

export function FacilitiesPanel() {
  const game = useGameStore((s) => s.game);
  const closeModal = useGameStore((s) => s.closeModal);
  const switchFacility = useGameStore((s) => s.switchFacility);
  const dispatchAction = useGameStore((s) => s.dispatchAction);

  return (
    <ModalShell
      title={t('facilities.title', undefined, game.locale)}
      subtitle={`${formatCurrencyEUR(game.economy.balanceEur, game.locale)}`}
      icon={<Building2 className="h-4 w-4 text-dc-compute" />}
      size="full"
      onClose={closeModal}
      headerActions={
        <div
          className="hidden items-center gap-1 rounded-lg border border-dc-border bg-dc-bg/80 p-0.5 sm:flex"
          aria-label={t('facilities.quickSwitch', undefined, game.locale)}
        >
          {FACILITY_DEFINITIONS.map((def) => {
            const inst = game.facilities[def.id];
            if (!inst) return null;
            const isActive = game.activeFacilityId === def.id;
            const outage = inst.telemetry.powerOutageActive;
            return (
              <button
                key={def.id}
                type="button"
                disabled={!inst.unlocked}
                onClick={() => switchFacility(def.id)}
                className={`flex items-center gap-1 rounded px-2 py-1 text-[11px] font-medium transition ${
                  isActive
                    ? 'bg-dc-compute/25 text-dc-compute ring-1 ring-dc-compute/40'
                    : inst.unlocked
                      ? 'text-dc-muted hover:bg-dc-active hover:text-dc-text'
                      : 'cursor-not-allowed text-dc-muted/45'
                }`}
              >
                {!inst.unlocked && <Lock className="h-3 w-3" />}
                {outage && <ZapOff className="h-3 w-3 text-dc-danger" />}
                <span>{t(FACILITY_ROOM_SHORT_KEY[def.id], undefined, game.locale)}</span>
              </button>
            );
          })}
        </div>
      }
    >
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 xl:grid-cols-3">
        {FACILITY_DEFINITIONS.map((def) => {
          const inst = game.facilities[def.id];
          if (!inst) return null;
          const isActive = game.activeFacilityId === def.id;
          const tel = inst.telemetry;
          const affordable = game.economy.balanceEur >= def.purchaseCostEur;
          const powerPct = inst.maxPowerKw > 0 ? (tel.totalPowerKw / inst.maxPowerKw) * 100 : 0;
          const staffCount = game.employees.filter(
            (e) => e.assignedFacilityId === def.id,
          ).length;

          return (
            <div
              key={def.id}
              className={`flex flex-col justify-between rounded-xl border p-4 ${
                tel.powerOutageActive
                  ? 'border-dc-danger/70 bg-dc-danger/5 ring-1 ring-dc-danger/30'
                  : isActive
                    ? 'border-dc-compute bg-dc-bg/85 ring-1 ring-dc-compute/30'
                    : inst.unlocked
                      ? 'border-dc-border bg-dc-bg/70'
                      : 'border-dc-border/70 bg-dc-bg/45'
              }`}
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-sm font-bold text-dc-text">
                        {t(def.nameKey, undefined, game.locale)}
                      </h3>
                      {isActive && (
                        <span className="rounded bg-dc-compute/20 px-2 py-0.5 text-[10px] font-semibold text-dc-compute">
                          {t('facilities.current', undefined, game.locale)}
                        </span>
                      )}
                      <span className="rounded bg-dc-active px-2 py-0.5 font-mono text-[10px] text-dc-muted">
                        {t('common.tier', { tier: def.tier }, game.locale)}
                      </span>
                      {!inst.unlocked && (
                        <span className="flex items-center gap-1 rounded bg-dc-active px-2 py-0.5 text-[10px] text-dc-muted">
                          <Lock className="h-3 w-3" />
                          {t('common.locked', undefined, game.locale)}
                        </span>
                      )}
                      {tel.powerOutageActive && (
                        <span className="inline-flex animate-pulse items-center gap-1 rounded bg-dc-danger/25 px-2 py-0.5 text-[10px] font-bold text-dc-danger">
                          <ZapOff className="h-3 w-3" />
                          {t('facilities.powerOutage', undefined, game.locale)}
                        </span>
                      )}
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-dc-muted">
                      {t(def.descriptionKey, undefined, game.locale)}
                    </p>
                  </div>
                </div>

                {/* Specs grid */}
                <div className="mt-3 grid grid-cols-2 gap-2 font-mono text-[11px]">
                  <div className="rounded-lg border border-dc-border/70 bg-dc-surface p-2">
                    <span className="block text-[9px] uppercase text-dc-muted">m²</span>
                    <span className="font-semibold text-dc-text">{def.areaSqm} m²</span>
                  </div>
                  <div className="rounded-lg border border-dc-border/70 bg-dc-surface p-2">
                    <span className="block text-[9px] uppercase text-dc-muted">
                      {t('facilities.rentMonthly', undefined, game.locale)}
                    </span>
                    <span className="font-semibold text-dc-energy">
                      {formatCurrencyEUR(def.monthlyRentEur, game.locale)}
                    </span>
                  </div>
                  <div className="rounded-lg border border-dc-border/70 bg-dc-surface p-2">
                    <span className="block text-[9px] uppercase text-dc-muted">
                      {t('facilities.connectivity', undefined, game.locale)}
                    </span>
                    <span className="font-semibold text-dc-compute">
                      {t('facilities.connectivityGbps', { gbps: def.connectivityGbps }, game.locale)}
                    </span>
                  </div>
                  <div className="rounded-lg border border-dc-border/70 bg-dc-surface p-2">
                    <span className="block text-[9px] uppercase text-dc-muted">
                      {t('facilities.passiveCooling', undefined, game.locale)}
                    </span>
                    <span className="font-semibold text-dc-money">{def.passiveCoolingKw} kW</span>
                  </div>
                  <div className="rounded-lg border border-dc-border/70 bg-dc-surface p-2">
                    <span className="block text-[9px] uppercase text-dc-muted">
                      {t('facilities.powerLimit', undefined, game.locale)}
                    </span>
                    <span className="font-semibold text-dc-energy">{def.baseMaxPowerKw} kW</span>
                  </div>
                  <div className="rounded-lg border border-dc-border/70 bg-dc-surface p-2">
                    <span className="block text-[9px] uppercase text-dc-muted">
                      {t('clients.activeContracts', undefined, game.locale)}
                    </span>
                    <span className="font-semibold text-dc-text">+{def.maxContractsBonus}</span>
                  </div>
                </div>

                {/* Live telemetry for unlocked rooms */}
                {inst.unlocked && (
                  <div className="mt-3 space-y-2 rounded-lg border border-dc-border/80 bg-dc-surface/70 p-3">
                    <StatBar
                      label={t('facilities.powerLimit', undefined, game.locale)}
                      valueText={`${formatPowerKw(tel.totalPowerKw, game.locale)} / ${formatPowerKw(inst.maxPowerKw, game.locale)}`}
                      percent={powerPct}
                      colorClass={tel.powerOverloaded ? 'bg-dc-danger' : powerPct > 85 ? 'bg-dc-energy' : 'bg-dc-money'}
                    />
                    <div className="grid grid-cols-3 gap-2 font-mono text-[11px]">
                      <div className="flex items-center gap-1 text-dc-compute">
                        <Thermometer className="h-3.5 w-3.5" />
                        <span>{formatTempC(tel.temperatureC, game.locale)}</span>
                      </div>
                      <div className="text-center text-dc-muted">
                        PUE <span className="font-semibold text-dc-text">{formatPue(tel.pue, game.locale)}</span>
                      </div>
                      <div className="text-right text-dc-muted">
                        {tr('facilities.throttle', 'Rend.', 'Perf.', undefined, game.locale)}{' '}
                        <span className={tel.throttleFactor < 1 ? 'text-dc-energy' : 'text-dc-money'}>
                          {Math.round(tel.throttleFactor * 100)}%
                        </span>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[10px]">
                      <span className={tel.fiberThrottled ? 'text-dc-energy' : 'text-dc-muted'}>
                        {t(
                          'facilities.fiberUtilization',
                          { pct: Math.round(tel.fiberUtilizationPct ?? 0) },
                          game.locale,
                        )}
                      </span>
                      {tel.fiberThrottled && (
                        <span className="rounded bg-dc-energy/20 px-1.5 py-0.5 text-[10px] font-semibold text-dc-energy">
                          {t('facilities.fiberThrottled', undefined, game.locale)}
                        </span>
                      )}
                    </div>

                    {/* UPS Backup & Assigned Staff */}
                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-dc-border/60 pt-2 font-mono text-[10px]">
                      <span
                        className={`inline-flex items-center gap-1 ${
                          tel.upsBackupKw > 0 ? 'text-dc-money' : 'text-dc-muted'
                        }`}
                      >
                        <BatteryCharging className="h-3.5 w-3.5" />
                        {tel.upsBackupKw > 0 ? (
                          <span>
                            {t('facilities.upsBackup', undefined, game.locale)}:{' '}
                            {formatPowerKw(tel.upsBackupKw, game.locale)} ·{' '}
                            {t(
                              'facilities.upsAutonomy',
                              { hours: Math.round(tel.upsAutonomyHours) },
                              game.locale,
                            )}
                          </span>
                        ) : (
                          <span>{t('facilities.upsNone', undefined, game.locale)}</span>
                        )}
                      </span>
                      <span className="inline-flex items-center gap-1 text-dc-muted">
                        <Users className="h-3 w-3" />
                        <span>{t('facilities.staffCount', { count: staffCount }, game.locale)}</span>
                      </span>
                    </div>
                  </div>
                )}

                {/* Power upgrades */}
                {inst.unlocked && def.powerUpgrades.length > 0 && (
                  <div className="mt-3 space-y-2">
                    <h4 className="text-[11px] font-semibold uppercase tracking-wider text-dc-muted">
                      {t('facilities.upgrades', undefined, game.locale)}
                    </h4>
                    {def.powerUpgrades.map((up) => {
                      const applied = inst.appliedUpgradeIds.includes(up.id);
                      const canAfford = game.economy.balanceEur >= up.costEur;
                      return (
                        <div
                          key={up.id}
                          className="flex items-center justify-between gap-2 rounded-lg border border-dc-border bg-dc-surface px-3 py-2"
                        >
                          <div className="flex min-w-0 items-center gap-2">
                            <Zap className="h-4 w-4 shrink-0 text-dc-energy" />
                            <span className="truncate text-xs text-dc-text">
                              {t(up.nameKey, undefined, game.locale)}
                            </span>
                          </div>
                          {applied ? (
                            <span className="flex shrink-0 items-center gap-1 text-[11px] font-medium text-dc-money">
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              {t('facilities.upgradeApplied', undefined, game.locale)}
                            </span>
                          ) : (
                            <button
                              type="button"
                              disabled={!canAfford}
                              onClick={() =>
                                dispatchAction({
                                  type: 'UPGRADE_FACILITY_POWER',
                                  facilityId: def.id,
                                  upgradeId: up.id,
                                })
                              }
                              className="shrink-0 rounded-md bg-dc-energy px-2.5 py-1 font-mono text-[11px] font-semibold text-dc-bg hover:brightness-110 disabled:opacity-40"
                            >
                              {formatCurrencyEUR(up.costEur, game.locale)}
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="mt-4">
                {inst.unlocked ? (
                  !isActive && (
                    <button
                      type="button"
                      onClick={() => {
                        switchFacility(def.id);
                        closeModal();
                      }}
                      className="w-full rounded-lg bg-dc-compute px-4 py-2 text-xs font-semibold text-dc-bg hover:brightness-110"
                    >
                      {t('facilities.switchTo', undefined, game.locale)}
                    </button>
                  )
                ) : (
                  <button
                    type="button"
                    disabled={!affordable}
                    onClick={() =>
                      dispatchAction({ type: 'BUY_FACILITY', facilityId: def.id })
                    }
                    className="w-full rounded-lg bg-dc-money px-4 py-2 text-xs font-semibold text-dc-bg hover:brightness-110 disabled:opacity-40"
                  >
                    {def.id === 'office-c'
                      ? t(
                          'facilities.unlockOfficeC',
                          { cost: formatCurrencyEUR(def.purchaseCostEur, game.locale) },
                          game.locale,
                        )
                      : def.id === 'metro-dc'
                        ? t(
                            'facilities.unlockMetroDc',
                            { cost: formatCurrencyEUR(def.purchaseCostEur, game.locale) },
                            game.locale,
                          )
                        : def.id === 'campus-hq'
                          ? t(
                              'facilities.unlockCampusHq',
                              { cost: formatCurrencyEUR(def.purchaseCostEur, game.locale) },
                              game.locale,
                            )
                          : t(
                              'facilities.buyFacility',
                              { cost: formatCurrencyEUR(def.purchaseCostEur, game.locale) },
                              game.locale,
                            )}
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </ModalShell>
  );
}
