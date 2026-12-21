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

const FACILITY_NAME_KEY: Record<string, string> = {
  garage: 'facility.garage.name',
  'nave-b1': 'facility.naveB1.name',
  'office-c': 'facility.officeC.name',
};

export function trNotif(
  code: string,
  params?: TranslationParams,
  locale?: GameLocale,
): string {
  const activeLocale = locale ?? getLocale();
  if (!params) {
    return tr(code, code, code, undefined, activeLocale);
  }
  const resolved: TranslationParams = { ...params };
  if (typeof params.titleKey === 'string' && resolved.title === undefined) {
    resolved.title = t(params.titleKey, params, activeLocale);
  }
  if (typeof params.nameKey === 'string') {
    resolved.name = t(params.nameKey, params, activeLocale);
  }
  if (typeof params.facilityId === 'string' && resolved.facility === undefined) {
    const key = FACILITY_NAME_KEY[params.facilityId];
    resolved.facility = key ? t(key, undefined, activeLocale) : params.facilityId;
  }
  if (typeof params.facility === 'string' && FACILITY_NAME_KEY[params.facility]) {
    resolved.facility = t(FACILITY_NAME_KEY[params.facility], undefined, activeLocale);
  }
  if (typeof params.role === 'string' && hasTranslationKey(`staff.role.${params.role}`)) {
    resolved.role = t(`staff.role.${params.role}`, undefined, activeLocale);
  }
  if (typeof params.datasetKey === 'string' && hasTranslationKey(params.datasetKey)) {
    resolved.dataset = t(params.datasetKey, undefined, activeLocale);
  }
  return tr(code, code, code, resolved, activeLocale);
}
