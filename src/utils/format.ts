import type { GameClock, GameLocale } from '@/sim/types';

function intlLocale(locale: GameLocale): string {
  return locale === 'en' ? 'en-US' : 'es-ES';
}

export function formatCurrencyEUR(
  amount: number,
  locale: GameLocale = 'es',
  options: { maximumFractionDigits?: number; minimumFractionDigits?: number } = {},
): string {
  const maxFrac = options.maximumFractionDigits ?? 0;
  const minFrac = options.minimumFractionDigits ?? 0;
  return new Intl.NumberFormat(intlLocale(locale), {
    style: 'currency',
    currency: 'EUR',
    minimumFractionDigits: minFrac,
    maximumFractionDigits: maxFrac,
  }).format(amount);
}

export function formatSignedCurrencyEUR(amount: number, locale: GameLocale = 'es'): string {
  const formatted = formatCurrencyEUR(Math.abs(amount), locale);
  if (amount > 0) return `+${formatted}`;
  if (amount < 0) return `-${formatted}`;
  return formatted;
}

export function formatNumber(
  value: number,
  locale: GameLocale = 'es',
  maximumFractionDigits: number = 1,
): string {
  return new Intl.NumberFormat(intlLocale(locale), {
    maximumFractionDigits,
  }).format(value);
}

export function formatPercent(
  valuePct: number,
  locale: GameLocale = 'es',
  maximumFractionDigits: number = 1,
): string {
  return `${formatNumber(valuePct, locale, maximumFractionDigits)}%`;
}

export function formatPowerKw(kw: number, locale: GameLocale = 'es'): string {
  if (Math.abs(kw) >= 1000) {
    return `${formatNumber(kw / 1000, locale, 2)} MW`;
  }
  return `${formatNumber(kw, locale, 2)} kW`;
}

export function formatTempC(tempC: number, locale: GameLocale = 'es'): string {
  return `${formatNumber(tempC, locale, 1)} °C`;
}

export function formatTflops(tflops: number, locale: GameLocale = 'es'): string {
  return `${formatNumber(tflops, locale, 0)} TFLOPS`;
}

export function formatVramGb(vramGb: number, locale: GameLocale = 'es'): string {
  return `${formatNumber(vramGb, locale, 0)} GB`;
}

export function formatPue(pue: number, locale: GameLocale = 'es'): string {
  return formatNumber(pue, locale, 2);
}

export function formatGameTime(clock: Pick<GameClock, 'tickInDay' | 'minutesPerTick'>): string {
  const totalMinutes = clock.tickInDay * clock.minutesPerTick;
  const hours = Math.floor(totalMinutes / 60) % 24;
  const minutes = totalMinutes % 60;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
}

export function formatGameDate(clock: GameClock, locale: GameLocale = 'es'): string {
  const dayLabel = locale === 'en' ? 'Day' : 'Día';
  return `${dayLabel} ${clock.day} · ${formatGameTime(clock)}`;
}

export function formatDurationFromTicks(
  ticks: number,
  minutesPerTick: number = 10,
  locale: GameLocale = 'es',
): string {
  const safeTicks = Math.max(0, Math.ceil(ticks));
  const totalMinutes = safeTicks * minutesPerTick;
  const days = Math.floor(totalMinutes / 1440);
  const hours = Math.floor((totalMinutes % 1440) / 60);
  const mins = totalMinutes % 60;
  const daySuffix = locale === 'en' ? 'd' : 'd';
  if (days > 0) return `${days}${daySuffix} ${hours}h`;
  if (hours > 0) return `${hours}h ${mins}m`;
  return `${mins}m`;
}
