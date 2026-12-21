import { BrainCircuit, Cpu, Clock3 } from 'lucide-react';
import { formatDurationFromTicks, formatPercent, t } from '@/i18n';
import { useGameEngines, useGameStore } from '../store/GameStoreContext';
import {
  getActiveTrainingModel,
  getServerEffectiveGpuCount,
  getTrainingEtaTicksPreview,
} from '../utils/simHelpers';
import { StatBar } from './StatBar';

export function TrainingTracker() {
  const game = useGameStore((s) => s.game);
  const openModal = useGameStore((s) => s.openModal);
  const setSelectedModelId = useGameStore((s) => s.setSelectedModelId);
  const engines = useGameEngines();

  const activeModel = getActiveTrainingModel(game);

  const handleClick = () => {
    if (activeModel) {
      setSelectedModelId(activeModel.id);
    }
    openModal('ai');
  };

  if (!activeModel) {
    return (
      <button
        type="button"
        onClick={handleClick}
        className="pointer-events-auto flex w-64 items-center gap-2.5 rounded-xl border border-dc-border bg-dc-surface/90 p-3 text-left shadow-xl shadow-black/40 backdrop-blur-md transition hover:border-dc-ai/50 hover:bg-dc-active/70"
      >
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-dc-border bg-dc-bg/80 text-dc-muted">
          <BrainCircuit className="h-4 w-4" />
        </div>
        <div className="min-w-0">
          <span className="block text-[10px] uppercase tracking-wider text-dc-muted">
            {t('trainingWidget.title', undefined, game.locale)}
          </span>
          <span className="block truncate text-xs text-dc-text">
            {t('trainingWidget.idle', undefined, game.locale)}
          </span>
        </div>
      </button>
    );
  }

  const assignedGpus = game.servers
    .filter((s) => activeModel.assignedTrainingServerIds.includes(s.id))
    .reduce((sum, s) => sum + getServerEffectiveGpuCount(s), 0);

  const etaTicks =
    engines.training?.getActiveTrainingEtaTicks?.(game, activeModel) ??
    getTrainingEtaTicksPreview(game, activeModel);

  const etaLabel =
    etaTicks === null
      ? '--'
      : formatDurationFromTicks(etaTicks, game.clock.minutesPerTick, game.locale);

  return (
    <button
      type="button"
      onClick={handleClick}
      className="pointer-events-auto w-64 rounded-xl border border-dc-ai/50 bg-dc-surface/92 p-3 text-left shadow-xl shadow-black/40 backdrop-blur-md transition hover:border-dc-ai hover:bg-dc-active/80"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <BrainCircuit className="h-4 w-4 shrink-0 text-dc-ai animate-pulse" />
          <span className="truncate text-xs font-semibold text-dc-text">
            {activeModel.name}
          </span>
        </div>
        <span className="shrink-0 rounded bg-dc-ai/20 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-dc-ai">
          {activeModel.size}
        </span>
      </div>

      <div className="mt-2">
        <StatBar
          label={t(`ai.phase.${activeModel.phase}`, undefined, game.locale)}
          valueText={formatPercent(activeModel.progressPct, game.locale, 1)}
          percent={activeModel.progressPct}
          colorClass="bg-gradient-to-r from-dc-ai to-dc-compute"
        />
      </div>

      <div className="mt-2 flex items-center justify-between font-mono text-[10px] text-dc-muted">
        <span className="flex items-center gap-1">
          <Clock3 className="h-3 w-3 text-dc-compute" />
          {t('trainingWidget.eta', { eta: etaLabel }, game.locale)}
        </span>
        <span className="flex items-center gap-1">
          <Cpu className="h-3 w-3 text-dc-ai" />
          {t('trainingWidget.gpus', { count: assignedGpus }, game.locale)}
        </span>
      </div>
    </button>
  );
}
