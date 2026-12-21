interface StatBarProps {
  label?: string;
  valueText?: string;
  percent: number;
  colorClass?: string;
  heightClass?: string;
  showTrackBorder?: boolean;
}

export function StatBar({
  label,
  valueText,
  percent,
  colorClass = 'bg-dc-compute',
  heightClass = 'h-2',
  showTrackBorder = true,
}: StatBarProps) {
  const clamped = Math.max(0, Math.min(100, Number.isFinite(percent) ? percent : 0));

  return (
    <div className="w-full">
      {(label || valueText) && (
        <div className="mb-1 flex items-center justify-between gap-2 text-xs">
          <span className="truncate text-dc-muted">{label}</span>
          <span className="shrink-0 font-mono font-medium tabular-nums text-dc-text">
            {valueText}
          </span>
        </div>
      )}
      <div
        className={`w-full overflow-hidden rounded-full bg-dc-bg/90 ${
          showTrackBorder ? 'border border-dc-border/80' : ''
        } ${heightClass}`}
      >
        <div
          className={`h-full rounded-full transition-all duration-200 ${colorClass}`}
          style={{ width: `${clamped}%` }}
        />
      </div>
    </div>
  );
}
