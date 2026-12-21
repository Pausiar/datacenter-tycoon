export interface DonutSlice {
  id: string;
  label: string;
  value: number;
  color: string;
}

interface DonutChartProps {
  slices: DonutSlice[];
  size?: number;
  strokeWidth?: number;
  centerTop?: string;
  centerBottom?: string;
}

export function DonutChart({
  slices,
  size = 188,
  strokeWidth = 26,
  centerTop,
  centerBottom,
}: DonutChartProps) {
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const total = slices.reduce((sum, s) => sum + Math.max(0, s.value), 0) || 1;

  let offsetAcc = 0;

  return (
    <div className="flex flex-col items-center gap-3 sm:flex-row sm:items-center sm:gap-5">
      <div className="relative shrink-0" style={{ width: size, height: size }}>
        <svg
          width={size}
          height={size}
          viewBox={`0 0 ${size} ${size}`}
          className="-rotate-90"
        >
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke="#1E2B48"
            strokeWidth={strokeWidth}
          />
          {slices
            .filter((s) => s.value > 0)
            .map((slice) => {
              const frac = Math.max(0, slice.value) / total;
              const dash = frac * circumference;
              const currentOffset = offsetAcc;
              offsetAcc += dash;
              return (
                <circle
                  key={slice.id}
                  cx={size / 2}
                  cy={size / 2}
                  r={radius}
                  fill="none"
                  stroke={slice.color}
                  strokeWidth={strokeWidth}
                  strokeDasharray={`${dash} ${circumference - dash}`}
                  strokeDashoffset={-currentOffset}
                  className="transition-all duration-300"
                >
                  <title>{`${slice.label}: ${slice.value.toFixed(1)}%`}</title>
                </circle>
              );
            })}
        </svg>
        {(centerTop || centerBottom) && (
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
            {centerTop && (
              <span className="font-mono text-lg font-bold tabular-nums text-dc-text">
                {centerTop}
              </span>
            )}
            {centerBottom && (
              <span className="text-[11px] uppercase tracking-wider text-dc-muted">
                {centerBottom}
              </span>
            )}
          </div>
        )}
      </div>
      <ul className="grid w-full grid-cols-1 gap-1.5 text-xs">
        {slices.map((slice) => (
          <li key={slice.id} className="flex items-center justify-between gap-2">
            <span className="flex min-w-0 items-center gap-2">
              <span
                className="h-2.5 w-2.5 shrink-0 rounded-sm"
                style={{ backgroundColor: slice.color }}
              />
              <span className="truncate text-dc-text">{slice.label}</span>
            </span>
            <span className="shrink-0 font-mono tabular-nums text-dc-muted">
              {slice.value.toFixed(1)}%
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export interface LineSeries {
  id: string;
  label: string;
  color: string;
  values: number[];
  strokeWidth?: number;
  dashed?: boolean;
}

interface MultiLineChartProps {
  series: LineSeries[];
  labels: string[];
  height?: number;
  minY?: number;
  maxY?: number;
  formatY?: (val: number) => string;
  emptyText?: string;
}

export function MultiLineChart({
  series,
  labels,
  height = 190,
  minY,
  maxY,
  formatY = (v) => v.toFixed(0),
  emptyText = '-',
}: MultiLineChartProps) {
  const width = 520;
  const padL = 52;
  const padR = 14;
  const padT = 14;
  const padB = 26;
  const innerW = width - padL - padR;
  const innerH = height - padT - padB;

  const allValues = series.flatMap((s) => s.values.filter((v) => Number.isFinite(v)));
  if (allValues.length === 0 || labels.length === 0) {
    return (
      <div
        className="flex items-center justify-center rounded-lg border border-dc-border bg-dc-bg/60 text-xs text-dc-muted"
        style={{ height }}
      >
        {emptyText}
      </div>
    );
  }

  const computedMin = minY ?? Math.min(0, ...allValues);
  const computedMax = maxY ?? Math.max(...allValues);
  const safeSpan = computedMax - computedMin <= 0.001 ? 1 : computedMax - computedMin;

  const xFor = (idx: number): number => {
    if (labels.length <= 1) return padL + innerW / 2;
    return padL + (idx / (labels.length - 1)) * innerW;
  };
  const yFor = (val: number): number => padT + innerH - ((val - computedMin) / safeSpan) * innerH;

  const gridTicks = [0, 0.25, 0.5, 0.75, 1];
  const labelIndices =
    labels.length <= 4
      ? labels.map((_, i) => i)
      : [0, Math.floor((labels.length - 1) / 2), labels.length - 1];

  return (
    <div className="w-full">
      <svg viewBox={`0 0 ${width} ${height}`} className="h-auto w-full">
        {gridTicks.map((t) => {
          const val = computedMin + t * safeSpan;
          const y = yFor(val);
          return (
            <g key={t}>
              <line
                x1={padL}
                y1={y}
                x2={width - padR}
                y2={y}
                stroke="#25324D"
                strokeWidth="1"
                strokeDasharray="3 4"
              />
              <text
                x={padL - 8}
                y={y + 4}
                textAnchor="end"
                fill="#94A3B8"
                fontSize="10"
                fontFamily="JetBrains Mono, ui-monospace, monospace"
              >
                {formatY(val)}
              </text>
            </g>
          );
        })}

        {computedMin < 0 && computedMax > 0 && (
          <line
            x1={padL}
            y1={yFor(0)}
            x2={width - padR}
            y2={yFor(0)}
            stroke="#64748B"
            strokeWidth="1"
          />
        )}

        {series.map((s) => {
          const pts = s.values
            .map((v, idx) => `${xFor(idx).toFixed(1)},${yFor(v).toFixed(1)}`)
            .join(' ');
          return (
            <g key={s.id}>
              {s.values.length > 1 ? (
                <polyline
                  fill="none"
                  stroke={s.color}
                  strokeWidth={s.strokeWidth ?? 2}
                  strokeLinejoin="round"
                  strokeLinecap="round"
                  strokeDasharray={s.dashed ? '4 4' : undefined}
                  points={pts}
                />
              ) : (
                <circle cx={xFor(0)} cy={yFor(s.values[0])} r={3.5} fill={s.color} />
              )}
              {s.values.length > 0 && (
                <circle
                  cx={xFor(s.values.length - 1)}
                  cy={yFor(s.values[s.values.length - 1])}
                  r={3}
                  fill={s.color}
                />
              )}
            </g>
          );
        })}

        {labelIndices.map((idx) => (
          <text
            key={idx}
            x={xFor(idx)}
            y={height - 7}
            textAnchor="middle"
            fill="#94A3B8"
            fontSize="10"
            fontFamily="JetBrains Mono, ui-monospace, monospace"
          >
            {labels[idx]}
          </text>
        ))}
      </svg>

      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-dc-muted">
        {series.map((s) => (
          <span key={s.id} className="flex items-center gap-1.5">
            <span
              className="h-2 w-3 rounded-sm"
              style={{ backgroundColor: s.color }}
            />
            <span>{s.label}</span>
          </span>
        ))}
      </div>
    </div>
  );
}
