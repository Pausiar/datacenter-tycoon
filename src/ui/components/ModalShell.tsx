import type { ReactNode } from 'react';
import { X } from 'lucide-react';
import { t } from '@/i18n';

interface ModalShellProps {
  title: string;
  subtitle?: string;
  icon?: ReactNode;
  headerActions?: ReactNode;
  onClose: () => void;
  size?: 'md' | 'lg' | 'xl' | 'full';
  children: ReactNode;
}

const SIZE_CLASSES: Record<NonNullable<ModalShellProps['size']>, string> = {
  md: 'max-w-2xl',
  lg: 'max-w-4xl',
  xl: 'max-w-6xl',
  full: 'max-w-[1320px]',
};

export function ModalShell({
  title,
  subtitle,
  icon,
  headerActions,
  onClose,
  size = 'xl',
  children,
}: ModalShellProps) {
  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-black/65 p-3 sm:p-5 backdrop-blur-sm"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div
        className={`flex max-h-[90vh] w-full flex-col overflow-hidden rounded-xl border border-dc-border bg-dc-surface/95 shadow-2xl shadow-black/60 ${SIZE_CLASSES[size]}`}
      >
        <header className="flex shrink-0 items-center justify-between gap-3 border-b border-dc-border bg-dc-bg/70 px-5 py-3.5">
          <div className="flex min-w-0 items-center gap-3">
            {icon && (
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-dc-border bg-dc-active text-dc-compute">
                {icon}
              </div>
            )}
            <div className="min-w-0">
              <h2 className="truncate text-base font-semibold tracking-wide text-dc-text">
                {title}
              </h2>
              {subtitle && (
                <p className="truncate text-xs text-dc-muted">{subtitle}</p>
              )}
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {headerActions}
            <button
              type="button"
              onClick={onClose}
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-dc-border bg-dc-bg/60 text-dc-muted transition hover:border-dc-danger/60 hover:bg-dc-danger/15 hover:text-dc-text"
              aria-label={t('common.close')}
              title={t('common.close')}
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-5">{children}</div>
      </div>
    </div>
  );
}
