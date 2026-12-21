import type { ComponentType } from 'react';
import {
  BrainCircuit,
  Building2,
  Cpu,
  Database,
  FlaskConical,
  Hammer,
  Trophy,
  UserCog,
  Users,
  Wallet,
} from 'lucide-react';
import { t } from '@/i18n';
import { useGameStore } from '../store/GameStoreContext';
import type { NavSectionId } from '../store/useGameStore';

interface NavItem {
  id: NavSectionId;
  labelKey: string;
  icon: ComponentType<{ className?: string }>;
  accentClass: string;
}

const NAV_ITEMS: NavItem[] = [
  { id: 'facilities', labelKey: 'nav.facilities', icon: Building2, accentClass: 'text-dc-compute' },
  { id: 'build', labelKey: 'nav.build', icon: Hammer, accentClass: 'text-dc-energy' },
  { id: 'hardware', labelKey: 'nav.hardware', icon: Cpu, accentClass: 'text-dc-compute' },
  { id: 'ai', labelKey: 'nav.ai', icon: BrainCircuit, accentClass: 'text-dc-ai' },
  { id: 'datasets', labelKey: 'nav.datasets', icon: Database, accentClass: 'text-dc-compute' },
  { id: 'clients', labelKey: 'nav.clients', icon: Users, accentClass: 'text-dc-money' },
  { id: 'staff', labelKey: 'nav.staff', icon: UserCog, accentClass: 'text-dc-energy' },
  { id: 'research', labelKey: 'nav.research', icon: FlaskConical, accentClass: 'text-dc-ai' },
  { id: 'market', labelKey: 'nav.market', icon: Trophy, accentClass: 'text-dc-energy' },
  { id: 'finance', labelKey: 'nav.finance', icon: Wallet, accentClass: 'text-dc-money' },
];

export function Sidebar() {
  const locale = useGameStore((s) => s.game.locale);
  const activeSection = useGameStore((s) => s.activeSection);
  const buildMode = useGameStore((s) => s.buildMode);
  const setActiveSection = useGameStore((s) => s.setActiveSection);
  const models = useGameStore((s) => s.game.models);
  const offers = useGameStore((s) => s.game.availableOffers);
  const servers = useGameStore((s) => s.game.servers);
  const employees = useGameStore((s) => s.game.employees);
  const research = useGameStore((s) => s.game.research);

  const hasTraining = models.some((m) => m.status === 'training');
  const hasReadyModel = models.some((m) => m.status === 'ready');
  const hasFaulted = servers.some((s) => s.status === 'faulted');
  const hasResignationRisk = employees.some((e) => e.resignationWarningDays > 0);
  const hasActiveResearch = research.activeProjects.length > 0;

  return (
    <nav
      className="z-20 flex w-[72px] shrink-0 flex-col gap-1 overflow-y-auto border-r border-dc-border bg-dc-surface/90 p-1.5 backdrop-blur-md lg:w-44 lg:p-2"
      aria-label={t('app.title', undefined, locale)}
    >
      {NAV_ITEMS.map((item) => {
        const Icon = item.icon;
        const isActive = item.id === 'build' ? buildMode : activeSection === item.id;
        const showDot =
          (item.id === 'ai' && (hasTraining || hasReadyModel)) ||
          (item.id === 'hardware' && hasFaulted) ||
          (item.id === 'clients' && offers.length > 0 && models.some((m) => m.status === 'published')) ||
          (item.id === 'staff' && hasResignationRisk) ||
          (item.id === 'research' && hasActiveResearch);

        const dotColor =
          item.id === 'hardware' || item.id === 'staff'
            ? 'bg-dc-danger'
            : item.id === 'ai' && hasReadyModel
              ? 'bg-dc-money'
              : item.id === 'ai' || item.id === 'research'
                ? 'bg-dc-ai animate-pulse'
                : 'bg-dc-money';

        return (
          <button
            key={item.id}
            type="button"
            onClick={() => setActiveSection(item.id)}
            title={t(item.labelKey, undefined, locale)}
            className={`group relative flex flex-col items-center gap-1 rounded-lg border px-2 py-2 text-center transition lg:flex-row lg:gap-2.5 lg:px-3 lg:py-2.5 lg:text-left ${
              isActive
                ? 'border-dc-compute/50 bg-dc-active text-dc-text shadow-sm'
                : 'border-transparent bg-transparent text-dc-muted hover:border-dc-border hover:bg-dc-bg/60 hover:text-dc-text'
            }`}
          >
            <Icon className={`h-4 w-4 shrink-0 ${isActive ? item.accentClass : 'text-dc-muted group-hover:text-dc-text'}`} />
            <span className="w-full truncate text-[10px] font-medium leading-tight lg:text-xs">
              {t(item.labelKey, undefined, locale)}
            </span>
            {showDot && (
              <span
                className={`absolute right-1.5 top-1.5 h-2 w-2 rounded-full lg:right-2.5 lg:top-1/2 lg:-translate-y-1/2 ${dotColor}`}
              />
            )}
          </button>
        );
      })}
    </nav>
  );
}
