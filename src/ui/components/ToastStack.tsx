import { useEffect } from 'react';
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from 'lucide-react';
import { useGameStore } from '../store/GameStoreContext';
import { tr } from '../utils/i18nHelper';

const TOAST_LIFETIME_MS = 5000;

export function ToastStack() {
  const toasts = useGameStore((s) => s.toasts);
  const locale = useGameStore((s) => s.game.locale);
  const activeModal = useGameStore((s) => s.activeModal);
  const dismissToast = useGameStore((s) => s.dismissToast);

  useEffect(() => {
    if (toasts.length === 0) return;
    const timer = window.setInterval(() => {
      const now = Date.now();
      for (const toast of toasts) {
        if (now - toast.createdAtMs >= TOAST_LIFETIME_MS) {
          dismissToast(toast.id);
        }
      }
    }, 500);
    return () => window.clearInterval(timer);
  }, [toasts, dismissToast]);

  if (toasts.length === 0) return null;

  return (
    <div
      className={`pointer-events-none fixed right-3 z-50 flex w-80 max-w-[92vw] flex-col gap-2 ${
        activeModal !== 'none' ? 'bottom-3' : 'top-16'
      }`}
      aria-live="polite"
    >
      {toasts.map((toast) => {
        const style =
          toast.severity === 'danger'
            ? {
                box: 'border-dc-danger/60 bg-dc-surface/95 text-dc-text',
                icon: <XCircle className="h-4 w-4 shrink-0 text-dc-danger" />,
              }
            : toast.severity === 'warning'
              ? {
                  box: 'border-dc-energy/60 bg-dc-surface/95 text-dc-text',
                  icon: <AlertTriangle className="h-4 w-4 shrink-0 text-dc-energy" />,
                }
              : toast.severity === 'success'
                ? {
                    box: 'border-dc-money/60 bg-dc-surface/95 text-dc-text',
                    icon: <CheckCircle2 className="h-4 w-4 shrink-0 text-dc-money" />,
                  }
                : {
                    box: 'border-dc-compute/60 bg-dc-surface/95 text-dc-text',
                    icon: <Info className="h-4 w-4 shrink-0 text-dc-compute" />,
                  };

        return (
          <div
            key={toast.id}
            className={`pointer-events-auto flex items-start gap-2.5 rounded-lg border p-3 shadow-xl shadow-black/50 backdrop-blur-md ${style.box}`}
          >
            {style.icon}
            <p className="min-w-0 flex-1 text-xs leading-snug">
              {tr(toast.code, toast.code, toast.code, toast.params, locale)}
            </p>
            <button
              type="button"
              onClick={() => dismissToast(toast.id)}
              className="shrink-0 text-dc-muted transition hover:text-dc-text"
              aria-label="close"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
