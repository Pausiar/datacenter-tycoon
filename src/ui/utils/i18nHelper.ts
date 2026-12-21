import { getLocale, hasTranslationKey, t, type TranslationParams } from '@/i18n';
import type { GameLocale } from '@/sim/types';

/**
 * Uses the repository i18n dictionary when the key exists, and falls back to
 * localized placeholder text for keys proposed for integration into src/i18n/.
 */
export function tr(
  key: string,
  fallbackEs: string,
  fallbackEn: string,
  params?: TranslationParams,
  locale?: GameLocale,
): string {
  const activeLocale = locale ?? getLocale();
  if (hasTranslationKey(key)) {
    return t(key, params, activeLocale);
  }
  const template = activeLocale === 'en' ? fallbackEn : fallbackEs;
  if (!params) {
    return template;
  }
  return template.replace(/\{(\w+)\}/g, (_match, token: string) => {
    const val = params[token];
    return val === undefined ? `{${token}}` : String(val);
  });
}
