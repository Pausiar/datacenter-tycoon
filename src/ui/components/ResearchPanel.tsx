import { useState } from 'react';
import {
  CheckCircle2,
  Cpu,
  Database,
  FlaskConical,
  Lock,
  Play,
  Snowflake,
  Sparkles,
  Wifi,
  Workflow,
  XCircle,
  BrainCircuit,
} from 'lucide-react';
import { RESEARCH_NODES, getComponentById, getDatasetById, getResearchNodeById } from '@/data';
import { formatCurrencyEUR, formatNumber, hasTranslationKey, t } from '@/i18n';
import {
  RESEARCH_BRANCHES,
  type AISpecialty,
  type GameLocale,
  type ResearchBranch,
  type ResearchEffect,
  type ResearchNodeDef,
} from '@/sim/types';
import { useGameStore } from '../store/GameStoreContext';
import { ModalShell } from './ModalShell';
import { StatBar } from './StatBar';

const BRANCH_META: Record<
  ResearchBranch,
  { icon: typeof Cpu; colorClass: string; borderClass: string }
> = {
  hardware: {
    icon: Cpu,
    colorClass: 'text-dc-compute',
    borderClass: 'border-dc-compute/40',
  },
  ai_architecture: {
    icon: BrainCircuit,
    colorClass: 'text-dc-ai',
    borderClass: 'border-dc-ai/40',
  },
  cooling_power: {
    icon: Snowflake,
    colorClass: 'text-sky-400',
    borderClass: 'border-sky-400/40',
  },
  networking_data: {
    icon: Wifi,
    colorClass: 'text-dc-money',
    borderClass: 'border-dc-money/40',
  },
  automation: {
    icon: Workflow,
    colorClass: 'text-dc-energy',
    borderClass: 'border-dc-energy/40',
  },
};

const RESEARCH_TIERS = [1, 2, 3, 4, 5] as const;

function formatEffectTag(effect: ResearchEffect, locale: GameLocale): string {
  switch (effect.kind) {
    case 'unlock_component': {
      const key = `component.${effect.targetId}.name`;
      if (hasTranslationKey(key)) return t(key, undefined, locale);
      return getComponentById(effect.targetId ?? '')?.name ?? (effect.targetId ?? '');
    }
    case 'unlock_object':
      return t(`object.${effect.targetId}.name`, undefined, locale);
    case 'unlock_model_size':
      return t(`ai.size.${effect.targetId}`, undefined, locale);
    case 'unlock_dataset': {
      const dataset = getDatasetById(effect.targetId ?? '');
      return dataset ? t(dataset.nameKey, undefined, locale) : (effect.targetId ?? '');
    }
    case 'unlock_action':
      if (effect.targetId === 'GENERATE_SYNTHETIC_DATASET') {
        return t('research.synthetic.title', undefined, locale);
      }
      if (effect.targetId === 'ENQUEUE_AUTO_BUILD') {
        return t('research.auto_batch_assembly.name', undefined, locale);
      }
      return effect.targetId ?? '';
    case 'unlock_contract_tier':
      return t('common.tier', { tier: effect.value ?? 0 }, locale);
    case 'inference_vram_mult':
    case 'multi_model_overhead_mult':
    case 'training_vram_mult':
    case 'training_speed_mult':
    case 'inference_efficiency_mult':
    case 'multi_server_training_speed_mult':
    case 'dataset_quality_mult':
    case 'idle_power_mult':
    case 'io_speed_mult':
    case 'hvac_capacity_mult':
    case 'electricity_rate_mult':
    case 'wear_rate_mult':
    case 'cyber_attack_mitigation':
      return `×${effect.value ?? 1}`;
    case 'model_base_quality_bonus':
      return `+${effect.value ?? 0}`;
    case 'pue_bonus':
      return `PUE ${effect.value ?? 0}`;
    case 'thermal_throttle_threshold_bonus_c':
      return `+${effect.value ?? 0} °C`;
    case 'bulk_component_discount':
      return `−${Math.round((effect.value ?? 0) * 100)}%`;
    case 'parallel_research_slots':
      return t('research.slots', { active: 0, max: effect.value ?? 1 }, locale);
    default:
      return effect.kind;
  }
}

export function ResearchPanel() {
  const game = useGameStore((s) => s.game);
  const closeModal = useGameStore((s) => s.closeModal);
  const dispatchAction = useGameStore((s) => s.dispatchAction);

  const [selectedBranch, setSelectedBranch] = useState<ResearchBranch | 'all'>('all');
  const [synthName, setSynthName] = useState('');
  const [synthSpecialty, setSynthSpecialty] = useState<AISpecialty>('conversational');

  const { research } = game;
  const maxSlots = research.unlockedNodeIds.includes('auto_parallel_rd') ? 2 : 1;
  const activeCount = research.activeProjects.length;
  const hasFreeSlot = activeCount < maxSlots;
  const synthUnlocked = research.unlockedNodeIds.includes('data_synthetic_gen');

  const visibleBranches =
    selectedBranch === 'all' ? RESEARCH_BRANCHES : [selectedBranch];

  const getNodeStatus = (node: ResearchNodeDef) => {
    if (research.unlockedNodeIds.includes(node.id)) return 'unlocked' as const;
    if (research.activeProjects.some((p) => p.nodeId === node.id)) return 'active' as const;
    const prereqsMet = node.prereqIds.every((id) => research.unlockedNodeIds.includes(id));
    return prereqsMet ? ('available' as const) : ('locked' as const);
  };

  const handleGenerateSynthetic = () => {
    if (!synthUnlocked) return;
    dispatchAction({
      type: 'GENERATE_SYNTHETIC_DATASET',
      name: synthName.trim() || undefined,
      specialty: synthSpecialty,
    });
    setSynthName('');
  };

  return (
    <ModalShell
      title={t('research.title', undefined, game.locale)}
      subtitle={`${formatNumber(research.pointsRp, game.locale, 0)} RP · ${t('research.rpRate', { rate: formatNumber(research.dailyRpRate, game.locale, 1) }, game.locale)} · ${t('research.slots', { active: activeCount, max: maxSlots }, game.locale)}`}
      icon={<FlaskConical className="h-4 w-4 text-dc-ai" />}
      size="full"
      onClose={closeModal}
      headerActions={
        <div className="flex items-center gap-2 font-mono text-xs">
          <span className="rounded-lg border border-dc-ai/40 bg-dc-ai/15 px-2.5 py-1 font-semibold text-dc-ai">
            {formatNumber(research.pointsRp, game.locale, 0)} RP
          </span>
          <span className="hidden rounded-lg border border-dc-money/40 bg-dc-money/10 px-2.5 py-1 font-semibold text-dc-money sm:inline">
            {formatCurrencyEUR(game.economy.balanceEur, game.locale)}
          </span>
        </div>
      }
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-1 rounded-lg border border-dc-border bg-dc-bg/75 p-1">
          <button
            type="button"
            onClick={() => setSelectedBranch('all')}
            className={`rounded-md px-3 py-1.5 text-xs font-medium transition ${
              selectedBranch === 'all'
                ? 'bg-dc-active text-dc-text ring-1 ring-dc-ai/40'
                : 'text-dc-muted hover:text-dc-text'
            }`}
          >
            {t('research.filterAll', undefined, game.locale)} ({RESEARCH_NODES.length})
          </button>
          {RESEARCH_BRANCHES.map((branch) => {
            const Icon = BRANCH_META[branch].icon;
            const branchNodes = RESEARCH_NODES.filter((n) => n.branch === branch);
            const doneCount = branchNodes.filter((n) =>
              research.unlockedNodeIds.includes(n.id),
            ).length;
            const active = selectedBranch === branch;
            return (
              <button
                key={branch}
                type="button"
                onClick={() => setSelectedBranch(branch)}
                className={`flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition ${
                  active
                    ? 'bg-dc-active text-dc-text ring-1 ring-dc-ai/40'
                    : 'text-dc-muted hover:text-dc-text'
                }`}
              >
                <Icon className={`h-3.5 w-3.5 ${BRANCH_META[branch].colorClass}`} />
                <span>{t(`research.branch.${branch}`, undefined, game.locale)}</span>
                <span className="font-mono text-[10px] text-dc-muted">
                  {doneCount}/{branchNodes.length}
                </span>
              </button>
            );
          })}
        </div>

        <div
          className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3.5 ${
            synthUnlocked
              ? 'border-dc-money/45 bg-dc-money/5'
              : 'border-dc-border/70 bg-dc-bg/50'
          }`}
        >
          <div className="flex min-w-0 items-center gap-3">
            <div
              className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border ${
                synthUnlocked
                  ? 'border-dc-money/40 bg-dc-money/15 text-dc-money'
                  : 'border-dc-border bg-dc-surface text-dc-muted'
              }`}
            >
              {synthUnlocked ? <Sparkles className="h-4 w-4" /> : <Database className="h-4 w-4" />}
            </div>
            <div className="min-w-0">
              <h3 className="text-xs font-semibold text-dc-text">
                {t('research.synthetic.title', undefined, game.locale)}
              </h3>
              <p className="text-[11px] text-dc-muted">
                {synthUnlocked
                  ? t('research.synthetic.desc', undefined, game.locale)
                  : t('research.synthetic.locked', undefined, game.locale)}
              </p>
            </div>
          </div>

          {synthUnlocked && (
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={synthName}
                onChange={(e) => setSynthName(e.target.value)}
                placeholder={t('research.synthetic.namePlaceholder', undefined, game.locale)}
                aria-label={t('research.synthetic.nameLabel', undefined, game.locale)}
                className="w-36 rounded-lg border border-dc-border bg-dc-surface px-2.5 py-1.5 text-xs text-dc-text outline-none focus:border-dc-money"
              />
              <select
                value={synthSpecialty}
                onChange={(e) => setSynthSpecialty(e.target.value as AISpecialty)}
                aria-label={t('research.synthetic.specialtyLabel', undefined, game.locale)}
                className="rounded-lg border border-dc-border bg-dc-surface px-2.5 py-1.5 text-xs text-dc-text outline-none focus:border-dc-money"
              >
                <option value="conversational">
                  {t('ai.specialty.conversational', undefined, game.locale)}
                </option>
                <option value="coding">{t('ai.specialty.coding', undefined, game.locale)}</option>
                <option value="reasoning">
                  {t('ai.specialty.reasoning', undefined, game.locale)}
                </option>
              </select>
              <button
                type="button"
                onClick={handleGenerateSynthetic}
                className="flex items-center gap-1.5 rounded-lg bg-dc-money px-3 py-1.5 text-xs font-semibold text-dc-bg hover:brightness-110"
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>{t('research.synthetic.button', undefined, game.locale)}</span>
              </button>
            </div>
          )}
        </div>

        <div
          className={`grid gap-3 ${
            selectedBranch === 'all'
              ? 'grid-cols-1 md:grid-cols-2 xl:grid-cols-5'
              : 'grid-cols-1'
          }`}
        >
          {visibleBranches.map((branch) => {
            const meta = BRANCH_META[branch];
            const Icon = meta.icon;
            const branchNodes = RESEARCH_NODES.filter((n) => n.branch === branch).sort(
              (a, b) => a.tier - b.tier || a.id.localeCompare(b.id),
            );

            return (
              <div
                key={branch}
                className={`flex flex-col gap-2.5 rounded-xl border ${meta.borderClass} bg-dc-bg/55 p-3`}
              >
                <div className="flex items-center gap-2 border-b border-dc-border/60 pb-2">
                  <Icon className={`h-4 w-4 shrink-0 ${meta.colorClass}`} />
                  <h3 className="truncate text-xs font-bold text-dc-text">
                    {t(`research.branch.${branch}`, undefined, game.locale)}
                  </h3>
                  <span className="ml-auto font-mono text-[10px] text-dc-muted">
                    {branchNodes.length}
                  </span>
                </div>
                {selectedBranch === 'all' ? (
                  <div className="flex max-h-[58vh] flex-col gap-2.5 overflow-y-auto pr-0.5">
                    {RESEARCH_TIERS.map((tier) => {
                      const tierNodes = branchNodes.filter((n) => n.tier === tier);
                      if (tierNodes.length === 0) return null;
                      return (
                        <div key={`${branch}-t${tier}`} className="space-y-1.5">
                          <div className="font-mono text-[9px] font-bold uppercase tracking-wide text-dc-muted">
                            {t('research.tierBadge', { tier }, game.locale)}
                          </div>
                          {tierNodes.map((node) => renderNodeCard(node, meta))}
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="grid grid-cols-1 gap-2 md:grid-cols-3 xl:grid-cols-5">
                    {RESEARCH_TIERS.map((tier) => {
                      const tierNodes = branchNodes.filter((n) => n.tier === tier);
                      return (
                        <div
                          key={`${branch}-col-t${tier}`}
                          className="flex min-h-[8rem] flex-col gap-2 rounded-lg border border-dc-border/50 bg-dc-bg/40 p-2"
                        >
                          <div className="font-mono text-[9px] font-bold uppercase tracking-wide text-dc-muted">
                            {t('research.tierBadge', { tier }, game.locale)}
                          </div>
                          {tierNodes.length === 0 ? (
                            <span className="text-[10px] text-dc-muted">
                              {t('common.none', undefined, game.locale)}
                            </span>
                          ) : (
                            tierNodes.map((node) => renderNodeCard(node, meta))
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </ModalShell>
  );

  function renderNodeCard(
    node: ResearchNodeDef,
    meta: (typeof BRANCH_META)[ResearchBranch],
  ) {
    const status = getNodeStatus(node);
    const activeProj = research.activeProjects.find((p) => p.nodeId === node.id);
    const progressPct = activeProj
      ? Math.min(100, (activeProj.progressDays / Math.max(1, activeProj.durationDays)) * 100)
      : 0;
    const remainingDays = activeProj
      ? Math.max(0, activeProj.durationDays - activeProj.progressDays)
      : node.durationDays;

    const canAfford =
      research.pointsRp >= node.costRp && game.economy.balanceEur >= node.costEur;
    const canStart = status === 'available' && hasFreeSlot && canAfford;

    const cardStyle =
      status === 'unlocked'
        ? 'border-dc-money/50 bg-dc-money/10'
        : status === 'active'
          ? 'border-dc-ai bg-dc-ai/15 ring-1 ring-dc-ai/40'
          : status === 'available'
            ? 'border-dc-border bg-dc-surface/90 hover:border-dc-compute/50'
            : 'border-dc-border/50 bg-dc-bg/40 opacity-75';

    const statusBadgeStyle =
      status === 'unlocked'
        ? 'bg-dc-money/20 text-dc-money'
        : status === 'active'
          ? 'bg-dc-ai/25 text-dc-ai'
          : status === 'available'
            ? 'bg-dc-compute/20 text-dc-compute'
            : 'bg-dc-active text-dc-muted';

    return (
      <div
        key={node.id}
        className={`flex flex-col justify-between gap-2.5 rounded-lg border p-3 transition ${cardStyle}`}
      >
        <div className="space-y-1.5">
          <div className="flex items-start justify-between gap-1.5">
            <span className={`font-mono text-[9px] font-bold uppercase ${meta.colorClass}`}>
              {t('research.tierBadge', { tier: node.tier }, game.locale)}
            </span>
            <span
              className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[9px] font-semibold ${statusBadgeStyle}`}
            >
              {status === 'unlocked' && <CheckCircle2 className="h-2.5 w-2.5" />}
              {status === 'locked' && <Lock className="h-2.5 w-2.5" />}
              <span>{t(`research.status.${status}`, undefined, game.locale)}</span>
            </span>
          </div>

          <h4 className="text-xs font-semibold leading-snug text-dc-text">
            {t(node.nameKey, undefined, game.locale)}
          </h4>
          <p className="text-[11px] leading-snug text-dc-muted">
            {t(node.descriptionKey, undefined, game.locale)}
          </p>

          {node.prereqIds.length > 0 && (
            <div className="flex flex-wrap gap-1">
              {node.prereqIds.map((id) => {
                const def = getResearchNodeById(id);
                const met = research.unlockedNodeIds.includes(id);
                return (
                  <span
                    key={id}
                    className={`rounded px-1.5 py-0.5 text-[9px] ${
                      met
                        ? 'bg-dc-money/15 text-dc-money'
                        : 'bg-dc-energy/15 text-dc-energy'
                    }`}
                  >
                    {def ? t(def.nameKey, undefined, game.locale) : id}
                  </span>
                );
              })}
            </div>
          )}
          {node.prereqIds.length > 0 && status === 'locked' && (
            <p className="text-[10px] text-dc-energy/90">
              {t(
                'research.prereqs',
                {
                  list: node.prereqIds
                    .map((id) => {
                      const def = getResearchNodeById(id);
                      return def ? t(def.nameKey, undefined, game.locale) : id;
                    })
                    .join(', '),
                },
                game.locale,
              )}
            </p>
          )}

          {node.effects.length > 0 && (
            <div className="flex flex-wrap gap-1">
              {node.effects.map((effect, idx) => (
                <span
                  key={`${node.id}-fx-${idx}`}
                  className="rounded border border-dc-border/70 bg-dc-bg/70 px-1.5 py-0.5 font-mono text-[9px] text-dc-muted"
                >
                  {formatEffectTag(effect, game.locale)}
                </span>
              ))}
            </div>
          )}
        </div>

        <div className="space-y-2 border-t border-dc-border/50 pt-2">
          <div className="flex flex-wrap items-center justify-between gap-1 font-mono text-[10px]">
            <span
              className={
                research.pointsRp >= node.costRp || status === 'unlocked' || status === 'active'
                  ? 'text-dc-ai'
                  : 'text-dc-danger'
              }
            >
              {t('research.costRp', { rp: node.costRp }, game.locale)}
            </span>
            <span
              className={
                game.economy.balanceEur >= node.costEur ||
                status === 'unlocked' ||
                status === 'active'
                  ? 'text-dc-money'
                  : 'text-dc-danger'
              }
            >
              {formatCurrencyEUR(node.costEur, game.locale)}
            </span>
            <span className="text-dc-muted">
              {t('research.duration', { days: node.durationDays }, game.locale)}
            </span>
          </div>

          {status === 'active' && (
            <div className="space-y-1.5">
              <StatBar
                valueText={t(
                  'research.progress',
                  {
                    pct: Math.round(progressPct),
                    remaining: remainingDays.toFixed(1),
                  },
                  game.locale,
                )}
                percent={progressPct}
                colorClass="bg-dc-ai"
                heightClass="h-1.5"
              />
              <button
                type="button"
                onClick={() => dispatchAction({ type: 'CANCEL_RESEARCH', nodeId: node.id })}
                className="flex w-full items-center justify-center gap-1 rounded-md border border-dc-danger/50 bg-dc-danger/10 px-2 py-1 text-[10px] font-semibold text-dc-danger hover:bg-dc-danger/20"
              >
                <XCircle className="h-3 w-3" />
                <span>{t('research.cancel', undefined, game.locale)}</span>
              </button>
            </div>
          )}

          {status === 'available' && (
            <button
              type="button"
              disabled={!canStart}
              onClick={() => dispatchAction({ type: 'START_RESEARCH', nodeId: node.id })}
              className="flex w-full items-center justify-center gap-1 rounded-md bg-dc-ai px-2.5 py-1.5 text-[11px] font-semibold text-white transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Play className="h-3 w-3" />
              <span>{t('research.start', undefined, game.locale)}</span>
            </button>
          )}
        </div>
      </div>
    );
  }
}
