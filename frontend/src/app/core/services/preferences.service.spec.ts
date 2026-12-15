import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { I18nService } from '../i18n/i18n.service';
import { PREFERENCES_STORAGE_KEY, PreferencesService } from './preferences.service';

function setBrowserLanguages(languages: string[]): void {
  vi.spyOn(navigator, 'languages', 'get').mockReturnValue(languages);
  vi.spyOn(navigator, 'language', 'get').mockReturnValue(languages[0] ?? '');
}

function clearLanguageCookie(): void {
  document.cookie = 'ks_lang=; path=/; max-age=0';
}

function create(): PreferencesService {
  TestBed.resetTestingModule();
  return TestBed.inject(PreferencesService);
}

describe('PreferencesService language', () => {
  beforeEach(() => {
    localStorage.clear();
    clearLanguageCookie();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    clearLanguageCookie();
    localStorage.clear();
  });

  it('follows the browser/system language when the visitor never chose', () => {
    setBrowserLanguages(['hi-IN', 'en-US']);
    const prefs = create();
    expect(prefs.language()).toBe('hi');
    expect(document.documentElement.lang).toBe('hi');
    // Nothing explicit was chosen, so nothing is pinned for later visits.
    expect(document.cookie).not.toContain('ks_lang=');
    expect(JSON.parse(localStorage.getItem(PREFERENCES_STORAGE_KEY) ?? '{}').language).toBeUndefined();
  });

  it('prefers the ks_lang cookie over the legacy key and the browser', () => {
    setBrowserLanguages(['en-US']);
    localStorage.setItem(PREFERENCES_STORAGE_KEY, JSON.stringify({ language: 'en', currency: 'USD' }));
    document.cookie = 'ks_lang=hi; path=/';
    const prefs = create();
    expect(prefs.language()).toBe('hi');
    expect(prefs.value().currency).toBe('USD');
    // The legacy key is brought in line with the cookie.
    expect(JSON.parse(localStorage.getItem(PREFERENCES_STORAGE_KEY) ?? '{}').language).toBe('hi');
  });

  it('migrates a legacy localStorage choice to the shared cookie', () => {
    setBrowserLanguages(['en-US']);
    localStorage.setItem(PREFERENCES_STORAGE_KEY, JSON.stringify({ language: 'hi' }));
    const prefs = create();
    expect(prefs.language()).toBe('hi');
    expect(document.cookie).toContain('ks_lang=hi');
  });

  it('ignores invalid stored values', () => {
    setBrowserLanguages(['hi']);
    localStorage.setItem(PREFERENCES_STORAGE_KEY, JSON.stringify({ language: 'fr', currency: 'XYZ', theme: 'neon' }));
    document.cookie = 'ks_lang=de; path=/';
    const prefs = create();
    expect(prefs.value()).toEqual({ language: 'hi', currency: 'INR', theme: 'system' });
  });

  it('applies a picked language at once and remembers it in the cookie and legacy key', () => {
    setBrowserLanguages(['en-US']);
    const prefs = create();
    const i18n = TestBed.inject(I18nService);
    expect(i18n.t('dashboard.title')).toBe('Your households');

    prefs.setLanguage('hi');
    expect(prefs.language()).toBe('hi');
    expect(i18n.t('dashboard.title')).toBe('आपके परिवार');
    expect(document.documentElement.lang).toBe('hi');
    expect(document.cookie).toContain('ks_lang=hi');
    expect(JSON.parse(localStorage.getItem(PREFERENCES_STORAGE_KEY) ?? '{}').language).toBe('hi');
  });

  it('does not pin the browser language when only currency/theme are saved', () => {
    setBrowserLanguages(['hi-IN']);
    const prefs = create();
    prefs.save({ ...prefs.value(), currency: 'EUR' });
    expect(JSON.parse(localStorage.getItem(PREFERENCES_STORAGE_KEY) ?? '{}')).toEqual({ currency: 'EUR', theme: 'system' });
    expect(document.cookie).not.toContain('ks_lang=');
  });
});

describe('I18nService formatting', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    clearLanguageCookie();
    localStorage.clear();
  });

  it('formats numbers, currency and plurals for the active locale', () => {
    setBrowserLanguages(['en-IN']);
    create();
    const i18n = TestBed.inject(I18nService);
    expect(i18n.plural('dashboard.members', 1)).toBe('1 member');
    expect(i18n.plural('dashboard.members', 3)).toBe('3 members');
    expect(i18n.money(1250, 'INR')).toBe(new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(1250));
    expect(i18n.label('category', 'Groceries')).toBe('Groceries');
    expect(i18n.label('category', 'Pet food')).toBe('Pet food');

    TestBed.inject(PreferencesService).setLanguage('hi');
    expect(i18n.plural('dashboard.members', 3)).toBe('3 सदस्य');
    expect(i18n.label('category', 'Groceries')).toBe('किराना');
    expect(i18n.monthYear('2026-12')).toBe(new Intl.DateTimeFormat('hi-IN', { month: 'long', year: 'numeric' }).format(new Date(2026, 11, 1)));
  });
});
