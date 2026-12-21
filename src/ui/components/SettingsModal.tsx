import { useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  Globe,
  HelpCircle,
  RotateCcw,
  Save,
  Settings,
  Upload,
} from 'lucide-react';
import { clearAutosave } from '@/save/storage';
import { t } from '@/i18n';
import type { GameLocale } from '@/sim/types';
import { useGameStore } from '../store/GameStoreContext';
import { tr } from '../utils/i18nHelper';
import { ModalShell } from './ModalShell';

export interface SettingsModalProps {
  onReplayTutorial?: () => void;
}

export function SettingsModal({ onReplayTutorial }: SettingsModalProps = {}) {
  const game = useGameStore((s) => s.game);
  const lastSavedAtIso = useGameStore((s) => s.lastSavedAtIso);
  const closeModal = useGameStore((s) => s.closeModal);
  const setLocale = useGameStore((s) => s.setLocale);
  const saveNow = useGameStore((s) => s.saveNow);
  const exportSave = useGameStore((s) => s.exportSave);
  const importSave = useGameStore((s) => s.importSave);
  const resetGame = useGameStore((s) => s.resetGame);
  const dispatchAction = useGameStore((s) => s.dispatchAction);

  const [companyName, setCompanyName] = useState(game.companyName);
  const [importError, setImportError] = useState<string | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handleExport = () => {
    const json = exportSave();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `datacenter-tycoon-day-${game.clock.day}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    setImportError(null);
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const res = importSave(text);
      if (!res.ok) {
        setImportError(t('settings.importError', { reason: res.error }, game.locale));
      } else {
        closeModal();
      }
    } catch (err) {
      const reason = err instanceof Error ? err.message : 'Read error';
      setImportError(t('settings.importError', { reason }, game.locale));
    } finally {
      e.target.value = '';
    }
  };

  const handleReset = () => {
    clearAutosave();
    resetGame(companyName.trim() || undefined);
    setConfirmReset(false);
  };

  return (
    <ModalShell
      title={t('settings.title', undefined, game.locale)}
      icon={<Settings className="h-4 w-4" />}
      size="md"
      onClose={closeModal}
    >
      <div className="space-y-5">
        {/* Company Name */}
        <div className="flex flex-col gap-2 rounded-xl border border-dc-border bg-dc-bg/70 p-4 sm:flex-row sm:items-end">
          <label className="flex-1 text-xs text-dc-muted">
            <span className="mb-1 block">{t('settings.companyName', undefined, game.locale)}</span>
            <input
              type="text"
              value={companyName}
              onChange={(e) => setCompanyName(e.target.value)}
              className="w-full rounded-lg border border-dc-border bg-dc-surface px-3 py-2 text-xs text-dc-text outline-none focus:border-dc-compute"
            />
          </label>
          <button
            type="button"
            onClick={() =>
              dispatchAction({ type: 'SET_COMPANY_NAME', name: companyName.trim() })
            }
            className="rounded-lg bg-dc-compute px-4 py-2 text-xs font-semibold text-dc-bg hover:brightness-110"
          >
            {t('common.save', undefined, game.locale)}
          </button>
        </div>

        {/* Language */}
        <div className="flex items-center justify-between gap-3 rounded-xl border border-dc-border bg-dc-bg/70 p-4">
          <div className="flex items-center gap-2 text-xs font-medium text-dc-text">
            <Globe className="h-4 w-4 text-dc-compute" />
            <span>{t('settings.language', undefined, game.locale)}</span>
          </div>
          <div className="flex gap-1 rounded-lg border border-dc-border bg-dc-surface p-0.5">
            {(['es', 'en'] as GameLocale[]).map((loc) => (
              <button
                key={loc}
                type="button"
                onClick={() => setLocale(loc)}
                className={`rounded-md px-3 py-1 font-mono text-xs font-semibold uppercase transition ${
                  game.locale === loc
                    ? 'bg-dc-compute text-dc-bg'
                    : 'text-dc-muted hover:text-dc-text'
                }`}
              >
                {loc}
              </button>
            ))}
          </div>
        </div>

        {/* Dynamic Events Toggle */}
        <div className="flex items-center justify-between gap-3 rounded-xl border border-dc-border bg-dc-bg/70 p-4">
          <div className="flex min-w-0 items-start gap-2.5">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-dc-energy" />
            <div>
              <span className="block text-xs font-medium text-dc-text">
                {t('settings.eventsEnabled', undefined, game.locale)}
              </span>
              <span className="mt-0.5 block text-[11px] text-dc-muted">
                {t('settings.eventsEnabledDesc', undefined, game.locale)}
              </span>
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={game.events.enabled}
            aria-label={t('settings.eventsEnabled', undefined, game.locale)}
            onClick={() =>
              dispatchAction({
                type: 'SET_EVENTS_ENABLED',
                enabled: !game.events.enabled,
              })
            }
            className={`relative h-6 w-11 shrink-0 rounded-full border transition ${
              game.events.enabled
                ? 'border-dc-money bg-dc-money/30'
                : 'border-dc-border bg-dc-surface'
            }`}
          >
            <span
              className={`block h-4 w-4 rounded-full transition-transform ${
                game.events.enabled
                  ? 'translate-x-5 bg-dc-money'
                  : 'translate-x-1 bg-dc-muted'
              }`}
            />
          </button>
        </div>

        {/* Replay Tutorial */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-dc-border bg-dc-bg/70 p-4">
          <div className="flex min-w-0 items-start gap-2.5">
            <HelpCircle className="mt-0.5 h-4 w-4 shrink-0 text-dc-compute" />
            <div>
              <span className="block text-xs font-medium text-dc-text">
                {t('settings.replayTutorial', undefined, game.locale)}
              </span>
              <span className="mt-0.5 block text-[11px] text-dc-muted">
                {t('settings.replayTutorialDesc', undefined, game.locale)}
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onReplayTutorial?.()}
            className="flex shrink-0 items-center gap-1.5 rounded-lg border border-dc-compute/50 bg-dc-compute/15 px-3 py-1.5 text-xs font-semibold text-dc-compute transition hover:bg-dc-compute/25"
          >
            <HelpCircle className="h-3.5 w-3.5" />
            <span>{t('settings.replayTutorial', undefined, game.locale)}</span>
          </button>
        </div>

        {/* Save / Export / Import */}
        <div className="space-y-3 rounded-xl border border-dc-border bg-dc-bg/70 p-4">
          <div className="flex items-center justify-between text-xs">
            <span className="text-dc-muted">
              {tr('settings.autosave', 'Autoguardado local', 'Local autosave', undefined, game.locale)}
            </span>
            <span className="flex items-center gap-1 font-mono text-[11px] text-dc-money">
              <CheckCircle2 className="h-3.5 w-3.5" />
              {lastSavedAtIso
                ? new Date(lastSavedAtIso).toLocaleTimeString(
                    game.locale === 'en' ? 'en-US' : 'es-ES',
                  )
                : tr('settings.ready', 'Activo', 'Ready', undefined, game.locale)}
            </span>
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <button
              type="button"
              onClick={saveNow}
              className="flex items-center justify-center gap-1.5 rounded-lg bg-dc-money px-3 py-2 text-xs font-semibold text-dc-bg hover:brightness-110"
            >
              <Save className="h-3.5 w-3.5" />
              <span>{t('settings.saveNow', undefined, game.locale)}</span>
            </button>
            <button
              type="button"
              onClick={handleExport}
              className="flex items-center justify-center gap-1.5 rounded-lg border border-dc-compute/50 bg-dc-compute/15 px-3 py-2 text-xs font-medium text-dc-compute hover:bg-dc-compute/25"
            >
              <Download className="h-3.5 w-3.5" />
              <span>{t('common.export', undefined, game.locale)} JSON</span>
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="flex items-center justify-center gap-1.5 rounded-lg border border-dc-border bg-dc-surface px-3 py-2 text-xs font-medium text-dc-text hover:bg-dc-active"
            >
              <Upload className="h-3.5 w-3.5" />
              <span>{t('common.import', undefined, game.locale)} JSON</span>
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="application/json,.json"
              className="hidden"
              onChange={handleImportFile}
            />
          </div>

          {importError && (
            <p className="rounded-lg border border-dc-danger/50 bg-dc-danger/10 px-3 py-2 text-xs text-dc-danger">
              {importError}
            </p>
          )}
        </div>

        {/* Reset */}
        <div className="rounded-xl border border-dc-danger/40 bg-dc-danger/5 p-4">
          {!confirmReset ? (
            <div className="flex items-center justify-between gap-3">
              <p className="text-xs text-dc-muted">
                {t('settings.resetConfirm', undefined, game.locale)}
              </p>
              <button
                type="button"
                onClick={() => setConfirmReset(true)}
                className="flex shrink-0 items-center gap-1.5 rounded-lg border border-dc-danger/60 bg-dc-danger/15 px-3 py-1.5 text-xs font-semibold text-dc-danger hover:bg-dc-danger/25"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>{t('settings.resetGame', undefined, game.locale)}</span>
              </button>
            </div>
          ) : (
            <div className="flex items-center justify-between gap-3">
              <span className="text-xs font-semibold text-dc-danger">
                {t('common.confirm', undefined, game.locale)}?
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmReset(false)}
                  className="rounded-lg border border-dc-border bg-dc-surface px-3 py-1.5 text-xs text-dc-text"
                >
                  {t('common.cancel', undefined, game.locale)}
                </button>
                <button
                  type="button"
                  onClick={handleReset}
                  className="rounded-lg bg-dc-danger px-3 py-1.5 text-xs font-semibold text-white"
                >
                  {t('settings.resetGame', undefined, game.locale)}
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Credits */}
        <div className="border-t border-dc-border pt-3 text-center font-mono text-[10px] text-dc-muted">
          {t('settings.versionLabel', undefined, game.locale)} ·{' '}
          {t('app.subtitle', undefined, game.locale)}
        </div>
      </div>
    </ModalShell>
  );
}
