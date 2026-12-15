import { Injectable, computed, signal } from '@angular/core';
import {
  AppLanguage,
  LANGUAGE_COOKIE,
  asLanguage,
  languageCookie,
  legacyLanguage,
  readCookie,
  resolveLanguage,
} from '../i18n/language';

export type { AppLanguage } from '../i18n/language';
export type AppCurrency = 'INR' | 'USD' | 'EUR' | 'GBP';
export type AppTheme = 'system' | 'light' | 'dark';

export interface AppPreferences {
  language: AppLanguage;
  currency: AppCurrency;
  theme: AppTheme;
}

/** Legacy key: also holds the language the visitor picked before the shared `ks_lang` cookie existed. */
export const PREFERENCES_STORAGE_KEY = 'ghar-ledger.preferences';
const CURRENCIES: readonly AppCurrency[] = ['INR', 'USD', 'EUR', 'GBP'];
const THEMES: readonly AppTheme[] = ['system', 'light', 'dark'];

function readStorage(key: string): string | null {
  try { return localStorage.getItem(key); } catch { return null; }
}

function parseStored(raw: string | null): Record<string, unknown> {
  if (!raw) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed as Record<string, unknown> : {};
  } catch {
    return {};
  }
}

/**
 * Display preferences. The language follows the shared keshavsingh.in contract (see
 * `core/i18n/language.ts`): `ks_lang` cookie, then this app's legacy localStorage value, then the
 * browser/system language, then English. Only an explicit pick is persisted, so a visitor who never
 * chose keeps following their browser language.
 */
@Injectable({ providedIn: 'root' })
export class PreferencesService {
  /** Whether the current language was explicitly chosen (cookie, legacy key or the picker). */
  private explicitLanguage = false;

  readonly value = signal<AppPreferences>(this.load());
  readonly language = computed(() => this.value().language);

  constructor() {
    const current = this.value();
    // Keep the cookie and the legacy key in step with whichever explicit choice won.
    if (this.explicitLanguage) {
      this.writeLanguageCookie(current.language);
      this.persist(current);
    }
    this.apply(current);
    // A language picked in another keshavsingh.in app (or tab) arrives via the shared cookie.
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') this.syncFromCookie();
    });
  }

  /** Called by the language picker: persists the choice everywhere and switches immediately. */
  setLanguage(language: AppLanguage): void {
    const valid = asLanguage(language);
    if (!valid) return;
    this.explicitLanguage = true;
    this.writeLanguageCookie(valid);
    const next = { ...this.value(), language: valid };
    this.value.set(next);
    this.persist(next);
    this.apply(next);
  }

  save(preferences: AppPreferences): void {
    if (preferences.language !== this.value().language) this.setLanguage(preferences.language);
    const next: AppPreferences = {
      language: this.value().language,
      currency: CURRENCIES.includes(preferences.currency) ? preferences.currency : this.value().currency,
      theme: THEMES.includes(preferences.theme) ? preferences.theme : this.value().theme,
    };
    this.value.set(next);
    this.persist(next);
    this.apply(next);
  }

  private load(): AppPreferences {
    const raw = readStorage(PREFERENCES_STORAGE_KEY);
    const stored = parseStored(raw);
    const resolved = resolveLanguage({
      cookie: readCookie(document.cookie, LANGUAGE_COOKIE),
      legacy: legacyLanguage(raw),
      languages: navigator.languages,
      language: navigator.language,
    });
    this.explicitLanguage = resolved.explicit;
    const currency = CURRENCIES.find((value) => value === stored['currency']) ?? 'INR';
    const theme = THEMES.find((value) => value === stored['theme']) ?? 'system';
    return { language: resolved.language, currency, theme };
  }

  private syncFromCookie(): void {
    const shared = asLanguage(readCookie(document.cookie, LANGUAGE_COOKIE));
    if (!shared || shared === this.value().language) return;
    this.explicitLanguage = true;
    const next = { ...this.value(), language: shared };
    this.value.set(next);
    this.persist(next);
    this.apply(next);
  }

  private persist(preferences: AppPreferences): void {
    const stored: Partial<AppPreferences> = { currency: preferences.currency, theme: preferences.theme };
    if (this.explicitLanguage) stored.language = preferences.language;
    try { localStorage.setItem(PREFERENCES_STORAGE_KEY, JSON.stringify(stored)); } catch { /* storage unavailable: keep in memory */ }
  }

  private writeLanguageCookie(language: AppLanguage): void {
    document.cookie = languageCookie(language, location.hostname, location.protocol);
  }

  private apply(preferences: AppPreferences): void {
    document.documentElement.lang = preferences.language;
    document.documentElement.dataset['theme'] = preferences.theme;
  }
}
