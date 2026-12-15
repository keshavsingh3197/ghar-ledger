import { Injectable, computed, effect, inject } from '@angular/core';
import { PreferencesService } from '../services/preferences.service';
import { AppLanguage, intlLocale } from './language';
import { TRANSLATIONS, TranslationKey } from './translations';

export type TranslationParams = Record<string, string | number>;
/** Keys that come in `.one` / `.other` pairs, addressed by their shared prefix. */
export type PluralKey = TranslationKey extends infer K ? K extends `${infer Base}.one` ? Base : never : never;

/** Replaces `{name}` placeholders; unknown placeholders are left as-is so a gap is visible in testing. */
export function interpolate(template: string, params?: TranslationParams): string {
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (match, name: string) => (name in params ? String(params[name]) : match));
}

export function translate(language: AppLanguage, key: TranslationKey, params?: TranslationParams): string {
  return interpolate(TRANSLATIONS[language][key] ?? TRANSLATIONS.en[key] ?? key, params);
}

/**
 * Translation + locale-aware formatting for the active language. Everything reads the language
 * signal, so templates (including OnPush ones) re-render as soon as the language changes.
 */
@Injectable({ providedIn: 'root' })
export class I18nService {
  private readonly preferences = inject(PreferencesService);
  private readonly formatters = new Map<string, Intl.DateTimeFormat | Intl.NumberFormat>();

  readonly language = computed(() => this.preferences.language());
  readonly locale = computed(() => intlLocale(this.language()));

  constructor() {
    effect(() => {
      document.title = this.t('app.title');
      document.querySelector('meta[name="description"]')?.setAttribute('content', this.t('app.description'));
    });
  }

  t(key: TranslationKey, params?: TranslationParams): string {
    return translate(this.language(), key, params);
  }

  /** Picks `${key}.one` for a count of exactly 1, otherwise `${key}.other`; `{count}` is filled in (formatted). */
  plural(key: PluralKey, count: number, params?: TranslationParams): string {
    const suffix = count === 1 ? 'one' : 'other';
    return this.t(`${key}.${suffix}` as TranslationKey, { ...params, count: this.number(count) });
  }

  /** Display label for a value stored in English (category, type, period); unknown values pass through. */
  label(prefix: 'category' | 'type' | 'period' | 'role', value: string | null | undefined): string {
    if (!value) return '';
    const key = `${prefix}.${value}` as TranslationKey;
    return key in TRANSLATIONS.en ? this.t(key) : value;
  }

  /** Date and time, e.g. "15 Dec 2026, 9:30 am" / "15 दिस॰ 2026, 9:30 am". */
  dateTime(value: string | number | Date | null | undefined): string {
    return this.formatDate(value, 'dateTime', { dateStyle: 'medium', timeStyle: 'short' });
  }

  /** Date only, e.g. "15 Dec 2026". Accepts ISO date strings (yyyy-MM-dd) as local dates. */
  date(value: string | number | Date | null | undefined): string {
    if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) value = new Date(`${value}T00:00:00`);
    return this.formatDate(value, 'date', { dateStyle: 'medium' });
  }

  /** Month name and year for a `yyyy-MM` value, e.g. "December 2026" / "दिसंबर 2026". */
  monthYear(yearMonth: string): string {
    const [year, month] = yearMonth.split('-').map(Number);
    if (!year || !month) return yearMonth;
    return this.formatDate(new Date(year, month - 1, 1), 'monthYear', { month: 'long', year: 'numeric' });
  }

  number(value: number | null | undefined): string {
    if (value === null || value === undefined || Number.isNaN(value)) return '';
    return (this.formatter('number', () => new Intl.NumberFormat(this.locale(), { maximumFractionDigits: 2 })) as Intl.NumberFormat).format(value);
  }

  money(value: number | null | undefined, currency: string): string {
    if (value === null || value === undefined || Number.isNaN(value)) return '';
    return (this.formatter(`money:${currency}`, () => new Intl.NumberFormat(this.locale(), { style: 'currency', currency })) as Intl.NumberFormat).format(value);
  }

  private formatDate(value: string | number | Date | null | undefined, id: string, options: Intl.DateTimeFormatOptions): string {
    if (value === null || value === undefined || value === '') return '';
    const date = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(date.getTime())) return '';
    return (this.formatter(id, () => new Intl.DateTimeFormat(this.locale(), options)) as Intl.DateTimeFormat).format(date);
  }

  private formatter(id: string, create: () => Intl.DateTimeFormat | Intl.NumberFormat): Intl.DateTimeFormat | Intl.NumberFormat {
    const cacheKey = `${this.locale()}|${id}`;
    let formatter = this.formatters.get(cacheKey);
    if (!formatter) {
      formatter = create();
      this.formatters.set(cacheKey, formatter);
    }
    return formatter;
  }
}
