import { useEffect, useState } from 'react';
import {
  BrainCircuit,
  ChevronLeft,
  ChevronRight,
  Compass,
  Cpu,
  Hammer,
  Server,
  Sparkles,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { t } from '@/i18n';
import { useGameStore } from '../store/GameStoreContext';

export interface TutorialModalProps {
  open: boolean;
  onClose: (markCompleted?: boolean) => void;
}

interface TutorialStepDef {
  id: string;
  icon: typeof Compass;
  accentClass: string;
  bgClass: string;
  borderClass: string;
  titleKey: string;
  bodyKey: string;
  tips: string[];
}

const TUTORIAL_STEPS: readonly TutorialStepDef[] = [
  {
    id: 'step1',
    icon: Compass,
    accentClass: 'text-dc-compute',
    bgClass: 'bg-dc-compute/15',
    borderClass: 'border-dc-compute/40',
    titleKey: 'tutorial.step1.title',
    bodyKey: 'tutorial.step1.body',
    tips: ['hud.speed.pause', 'hud.speed.1x', 'hud.speed.2x', 'hud.speed.4x'],
  },
  {
    id: 'step2',
    icon: Hammer,
    accentClass: 'text-dc-energy',
    bgClass: 'bg-dc-energy/15',
    borderClass: 'border-dc-energy/40',
    titleKey: 'tutorial.step2.title',
    bodyKey: 'tutorial.step2.body',
    tips: ['build.moveTool', 'build.rotateSelected', 'build.demolishTool'],
  },
  {
    id: 'step3',
    icon: Server,
    accentClass: 'text-dc-money',
    bgClass: 'bg-dc-money/15',
    borderClass: 'border-dc-money/40',
    titleKey: 'tutorial.step3.title',
    bodyKey: 'tutorial.step3.body',
    tips: ['object.floor_stand.name', 'hardware.editParts', 'hardware.tab.templates'],
  },
  {
    id: 'step4',
    icon: BrainCircuit,
    accentClass: 'text-dc-ai',
    bgClass: 'bg-dc-ai/15',
    borderClass: 'border-dc-ai/40',
    titleKey: 'tutorial.step4.title',
    bodyKey: 'tutorial.step4.body',
    tips: ['ai.size.1B', 'ai.publishModel', 'ai.discardModel'],
  },
  {
    id: 'step5',
    icon: Cpu,
    accentClass: 'text-dc-compute',
    bgClass: 'bg-dc-compute/15',
    borderClass: 'border-dc-compute/40',
    titleKey: 'tutorial.step5.title',
    bodyKey: 'tutorial.step5.body',
    tips: ['workload.inference', 'clients.assignIdleServers', 'clients.liveSla'],
  },
  {
    id: 'step6',
    icon: Users,
    accentClass: 'text-dc-energy',
    bgClass: 'bg-dc-energy/15',
    borderClass: 'border-dc-energy/40',
    titleKey: 'tutorial.step6.title',
    bodyKey: 'tutorial.step6.body',
    tips: ['overlay.thermal', 'overlay.power', 'object.ups_basic.name'],
  },
  {
    id: 'step7',
    icon: Wallet,
    accentClass: 'text-dc-money',
    bgClass: 'bg-dc-money/15',
    borderClass: 'border-dc-money/40',
    titleKey: 'tutorial.step7.title',
    bodyKey: 'tutorial.step7.body',
    tips: ['nav.staff', 'nav.research', 'finance.loans.title'],
  },
];

export function TutorialModal({ open, onClose }: TutorialModalProps) {
  const locale = useGameStore((s) => s.game.locale);
  const [stepIndex, setStepIndex] = useState(0);

  useEffect(() => {
    if (open) {
      setStepIndex(0);
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose(false);
      } else if (e.key === 'ArrowRight') {
        setStepIndex((prev) => Math.min(TUTORIAL_STEPS.length - 1, prev + 1));
      } else if (e.key === 'ArrowLeft') {
        setStepIndex((prev) => Math.max(0, prev - 1));
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  if (!open) {
    return null;
  }

  const totalSteps = TUTORIAL_STEPS.length;
  const currentStep = TUTORIAL_STEPS[stepIndex] ?? TUTORIAL_STEPS[0];
  const StepIcon = currentStep.icon;
  const isFirst = stepIndex === 0;
  const isLast = stepIndex === totalSteps - 1;
  const progressPct = ((stepIndex + 1) / totalSteps) * 100;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-3 sm:p-5 backdrop-blur-sm"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) {
          onClose(false);
        }
      }}
      role="dialog"
      aria-modal="true"
      aria-label={t('tutorial.title', undefined, locale)}
    >
      <div className="flex w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-dc-border bg-dc-surface/95 shadow-2xl shadow-black/70">
        {/* Header */}
        <header className="flex items-center justify-between gap-3 border-b border-dc-border bg-dc-bg/80 px-5 py-3.5">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-dc-border bg-dc-active text-dc-compute">
              <Sparkles className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <h2 className="truncate text-base font-semibold tracking-wide text-dc-text">
                {t('tutorial.title', undefined, locale)}
              </h2>
              <p className="font-mono text-[11px] text-dc-muted">
                {t(
                  'tutorial.stepCounter',
                  { current: stepIndex + 1, total: totalSteps },
                  locale,
                )}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onClose(false)}
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-dc-border bg-dc-bg/60 text-dc-muted transition hover:border-dc-danger/60 hover:bg-dc-danger/15 hover:text-dc-text"
            aria-label={t('common.close', undefined, locale)}
            title={t('common.close', undefined, locale)}
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        {/* Top progress bar */}
        <div className="h-1 w-full bg-dc-bg">
          <div
            className="h-full bg-gradient-to-r from-dc-compute via-dc-ai to-dc-money transition-all duration-300"
            style={{ width: `${progressPct}%` }}
          />
        </div>

        {/* Step body */}
        <div className="space-y-5 p-6">
          <div
            className={`flex flex-col items-start gap-4 rounded-xl border ${currentStep.borderClass} ${currentStep.bgClass} p-5 sm:flex-row sm:items-center`}
          >
            <div
              className={`flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl border ${currentStep.borderClass} bg-dc-bg/80 ${currentStep.accentClass}`}
            >
              <StepIcon className="h-7 w-7" />
            </div>
            <div className="min-w-0 space-y-2">
              <h3 className="text-lg font-bold text-dc-text">
                {t(currentStep.titleKey, undefined, locale)}
              </h3>
              <p className="text-sm leading-relaxed text-dc-text/85">
                {t(currentStep.bodyKey, undefined, locale)}
              </p>
            </div>
          </div>

          {/* Quick highlight tags */}
          <div className="flex flex-wrap gap-2">
            {currentStep.tips.map((tipKey) => (
              <span
                key={tipKey}
                className="rounded-lg border border-dc-border bg-dc-bg/70 px-2.5 py-1 font-mono text-[11px] text-dc-muted"
              >
                {t(tipKey, undefined, locale)}
              </span>
            ))}
          </div>

          {/* Interactive step dots */}
          <div className="flex items-center justify-center gap-2 pt-1">
            {TUTORIAL_STEPS.map((step, idx) => {
              const active = idx === stepIndex;
              const visited = idx < stepIndex;
              return (
                <button
                  key={step.id}
                  type="button"
                  onClick={() => setStepIndex(idx)}
                  aria-label={t(
                    'tutorial.stepCounter',
                    { current: idx + 1, total: totalSteps },
                    locale,
                  )}
                  className={`h-2.5 rounded-full transition-all ${
                    active
                      ? 'w-7 bg-dc-compute'
                      : visited
                        ? 'w-2.5 bg-dc-money/70 hover:bg-dc-money'
                        : 'w-2.5 bg-dc-border hover:bg-dc-muted'
                  }`}
                />
              );
            })}
          </div>
        </div>

        {/* Footer controls */}
        <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-dc-border bg-dc-bg/70 px-5 py-3.5">
          <button
            type="button"
            onClick={() => onClose(true)}
            className="rounded-lg border border-dc-border bg-transparent px-3 py-1.5 text-xs font-medium text-dc-muted transition hover:border-dc-muted hover:text-dc-text"
          >
            {t('tutorial.skip', undefined, locale)}
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={isFirst}
              onClick={() => setStepIndex((prev) => Math.max(0, prev - 1))}
              className="flex items-center gap-1 rounded-lg border border-dc-border bg-dc-surface px-3.5 py-1.5 text-xs font-medium text-dc-text transition hover:bg-dc-active disabled:cursor-not-allowed disabled:opacity-40"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
              <span>{t('tutorial.prev', undefined, locale)}</span>
            </button>

            {isLast ? (
              <button
                type="button"
                onClick={() => onClose(true)}
                className="flex items-center gap-1.5 rounded-lg bg-dc-money px-4 py-1.5 text-xs font-semibold text-dc-bg transition hover:brightness-110"
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>{t('tutorial.start', undefined, locale)}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setStepIndex((prev) => Math.min(totalSteps - 1, prev + 1))}
                className="flex items-center gap-1 rounded-lg bg-dc-compute px-4 py-1.5 text-xs font-semibold text-dc-bg transition hover:brightness-110"
              >
                <span>{t('tutorial.next', undefined, locale)}</span>
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </footer>
      </div>
    </div>
  );
}
