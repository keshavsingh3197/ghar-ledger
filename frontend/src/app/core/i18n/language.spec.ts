import { describe, expect, it } from 'vitest';
import {
  asLanguage,
  intlLocale,
  languageCookie,
  languageFromNavigator,
  legacyLanguage,
  readCookie,
  resolveLanguage,
} from './language';

describe('language resolution', () => {
  const none = { cookie: null, legacy: null, languages: [] as string[] };

  it('prefers the shared ks_lang cookie over everything else', () => {
    expect(resolveLanguage({ cookie: 'hi', legacy: 'en', languages: ['en-US'] }))
      .toEqual({ language: 'hi', explicit: true, source: 'cookie' });
  });

  it('falls back to the legacy localStorage choice when there is no cookie', () => {
    expect(resolveLanguage({ ...none, legacy: 'hi', languages: ['en-GB'] }))
      .toEqual({ language: 'hi', explicit: true, source: 'legacy' });
  });

  it('uses the first supported browser/system language when nothing was chosen', () => {
    expect(resolveLanguage({ ...none, languages: ['fr-FR', 'hi-IN', 'en-US'] }))
      .toEqual({ language: 'hi', explicit: false, source: 'browser' });
    expect(resolveLanguage({ ...none, languages: ['en-IN', 'hi'] }).language).toBe('en');
  });

  it('falls back to navigator.language when navigator.languages is empty', () => {
    expect(resolveLanguage({ ...none, languages: [], language: 'hi-IN' }).language).toBe('hi');
  });

  it('does not let a site default override the browser language', () => {
    expect(resolveLanguage({ ...none, languages: ['hi-IN'], siteDefault: 'en' }).language).toBe('hi');
    expect(resolveLanguage({ ...none, languages: ['en-US'], siteDefault: 'hi' }).language).toBe('en');
  });

  it('uses the site default, then English, when the browser offers no supported language', () => {
    expect(resolveLanguage({ ...none, languages: ['fr-FR'], siteDefault: 'hi' }))
      .toEqual({ language: 'hi', explicit: false, source: 'default' });
    expect(resolveLanguage({ ...none, languages: ['de'] }).language).toBe('en');
    expect(resolveLanguage({ cookie: null, legacy: null, languages: undefined }).language).toBe('en');
  });

  it('ignores invalid cookie and legacy values instead of trusting them', () => {
    expect(resolveLanguage({ cookie: 'fr', legacy: '<script>', languages: ['hi'] }).source).toBe('browser');
    expect(resolveLanguage({ cookie: 'hindi', legacy: 'english', languages: [] }).language).toBe('en');
    expect(asLanguage('HI')).toBe('hi');
    expect(asLanguage(' en ')).toBe('en');
    expect(asLanguage('hi-IN')).toBeNull();
    expect(asLanguage(42)).toBeNull();
  });

  it('matches navigator tags by their base language only', () => {
    expect(languageFromNavigator(['hin', 'en_GB'])).toBe('en');
    expect(languageFromNavigator(['ta-IN', 'bn'])).toBeNull();
  });
});

describe('cookie and legacy helpers', () => {
  it('reads ks_lang from a cookie string', () => {
    expect(readCookie('a=1; ks_lang=hi; b=2', 'ks_lang')).toBe('hi');
    expect(readCookie('xks_lang=hi', 'ks_lang')).toBeNull();
    expect(readCookie('', 'ks_lang')).toBeNull();
  });

  it('reads the language out of the legacy preferences JSON', () => {
    expect(legacyLanguage('{"language":"hi","currency":"INR"}')).toBe('hi');
    expect(legacyLanguage('{"currency":"INR"}')).toBeNull();
    expect(legacyLanguage('{"language":"fr"}')).toBeNull();
    expect(legacyLanguage('not json')).toBeNull();
    expect(legacyLanguage(null)).toBeNull();
  });

  it('shares the cookie across keshavsingh.in only when served from that domain', () => {
    const shared = languageCookie('hi', 'ghar.keshavsingh.in', 'https:');
    expect(shared).toContain('ks_lang=hi');
    expect(shared).toContain('path=/');
    expect(shared).toContain('max-age=31536000');
    expect(shared).toContain('SameSite=Lax');
    expect(shared).toContain('Domain=.keshavsingh.in');
    expect(shared).toContain('Secure');
    expect(languageCookie('en', 'keshavsingh.in', 'https:')).toContain('Domain=.keshavsingh.in');

    const local = languageCookie('en', 'localhost', 'http:');
    expect(local).not.toContain('Domain=');
    expect(local).not.toContain('Secure');
    expect(languageCookie('en', 'evilkeshavsingh.in', 'https:')).not.toContain('Domain=');
  });

  it('maps languages to Indian Intl locales', () => {
    expect(intlLocale('hi')).toBe('hi-IN');
    expect(intlLocale('en')).toBe('en-IN');
  });
});
