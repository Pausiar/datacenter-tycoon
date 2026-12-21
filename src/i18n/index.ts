import type { GameLocale } from '@/sim/types';
import esDict from './es.json';
import enDict from './en.json';

export type Locale = GameLocale;
export type TranslationKey = keyof typeof esDict;
export type TranslationParams = Record<string, string | number>;

const DICTIONARIES: Record<Locale, Record<TranslationKey, string>> = {
  es: esDict,
  en: enDict,
};

let activeLocale: Locale = 'es';

export function setLocale(locale: Locale): void {
  activeLocale = locale;
}

export function getLocale(): Locale {
  return activeLocale;
}

export function getDictionary(locale: Locale = activeLocale): Record<TranslationKey, string> {
  return DICTIONARIES[locale];
}

export function hasTranslationKey(key: string): key is TranslationKey {
  return Object.prototype.hasOwnProperty.call(DICTIONARIES.es, key);
}

export function t(
  key: TranslationKey | (string & {}),
  params?: TranslationParams,
  locale: Locale = activeLocale,
): string {
  const dict = DICTIONARIES[locale] as Record<string, string>;
  const fallback = DICTIONARIES.es as Record<string, string>;
  const template = dict[key] ?? fallback[key] ?? key;
  if (!params) {
    return template;
  }
  return template.replace(/\{(\w+)\}/g, (_match, token: string) => {
    const val = params[token];
    return val === undefined ? `{${token}}` : String(val);
  });
}

export {
  formatCurrencyEUR,
  formatSignedCurrencyEUR,
  formatNumber,
  formatPercent,
  formatPowerKw,
  formatTempC,
  formatTflops,
  formatVramGb,
  formatPue,
  formatGameTime,
  formatGameDate,
  formatDurationFromTicks,
} from '@/utils/format';
