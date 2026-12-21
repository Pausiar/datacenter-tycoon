import { useMemo } from 'react';
import { Cpu, Database, Server, Users, Wallet, Clock } from 'lucide-react';
import {
  DATASETS,
  HARDWARE_COMPONENTS,
  getFacilityDefById,
} from '@/data';
import { createInitialGameState } from '@/sim';
import { formatCurrencyEUR, formatGameDate, t } from '@/i18n';

export default function App() {
  const state = useMemo(() => createInitialGameState(), []);
  const facilityDef = getFacilityDefById(state.activeFacilityId);

  const cards = [
    {
      label: t('app.placeholder.cash'),
      value: formatCurrencyEUR(state.economy.balanceEur, state.locale),
      icon: Wallet,
      accent: 'text-dc-money',
    },
    {
      label: t('app.placeholder.facility'),
      value: `${t(facilityDef.nameKey)} (${facilityDef.gridWidth}×${facilityDef.gridHeight})`,
      icon: Server,
      accent: 'text-dc-compute',
    },
    {
      label: t('app.placeholder.catalog'),
      value: String(HARDWARE_COMPONENTS.length),
      icon: Cpu,
      accent: 'text-dc-energy',
    },
    {
      label: t('app.placeholder.rivals'),
      value: String(state.rivals.length),
      icon: Users,
      accent: 'text-dc-ai',
    },
    {
      label: t('app.placeholder.datasets'),
      value: String(DATASETS.length),
      icon: Database,
      accent: 'text-dc-compute',
    },
    {
      label: t('app.placeholder.clock'),
      value: formatGameDate(state.clock, state.locale),
      icon: Clock,
      accent: 'text-dc-text',
    },
  ];

  return (
    <div className="min-h-screen bg-dc-bg text-dc-text flex items-center justify-center p-6">
      <div className="w-full max-w-3xl rounded-xl border border-dc-border bg-dc-surface/95 p-8 shadow-2xl">
        <div className="flex items-center justify-between gap-4 border-b border-dc-border pb-5">
          <div>
            <h1 className="text-2xl font-bold tracking-wider text-dc-text">
              {t('app.title')}
            </h1>
            <p className="text-sm text-dc-muted mt-1">{t('app.subtitle')}</p>
          </div>
          <span className="rounded-full border border-dc-money/40 bg-dc-money/10 px-3 py-1 text-xs font-medium text-dc-money">
            {t('app.placeholder.badge')}
          </span>
        </div>

        <div className="mt-6">
          <h2 className="text-lg font-semibold text-dc-text">
            {t('app.placeholder.heading')}
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-dc-muted">
            {t('app.placeholder.desc')}
          </p>
        </div>

        <div className="mt-6 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {cards.map(({ label, value, icon: Icon, accent }) => (
            <div
              key={label}
              className="rounded-lg border border-dc-border bg-dc-bg/70 p-4"
            >
              <div className="flex items-center gap-2 text-xs text-dc-muted">
                <Icon className={`h-4 w-4 ${accent}`} />
                <span>{label}</span>
              </div>
              <div className="mt-2 text-base font-semibold text-dc-text">
                {value}
              </div>
            </div>
          ))}
        </div>

        <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-dc-border pt-4 text-xs text-dc-muted font-mono">
          <span>{state.companyName}</span>
          <span>
            {state.rivals.map((r) => r.name).join(' · ')}
          </span>
        </div>
      </div>
    </div>
  );
}
