/**
 * Language resolution shared by every keshavsingh.in app (the "language contract"):
 *
 * 1. The visitor's explicit choice — the shared `ks_lang` cookie, then this app's legacy
 *    localStorage preferences (`ghar-ledger.preferences`.language).
 * 2. The browser / system language — the first entry of `navigator.languages` (falling back to
 *    `navigator.language`) whose base language is `hi` or `en`.
 * 3. The site default, then `en`.
 *
 * Values are validated strictly against `hi | en`; anything else is ignored. Pure functions only,
 * so the order can be unit tested without a browser.
 */
export type AppLanguage = 'en' | 'hi';

export const SUPPORTED_LANGUAGES: readonly AppLanguage[] = ['en', 'hi'];
export const LANGUAGE_COOKIE = 'ks_lang';
export const DEFAULT_LANGUAGE: AppLanguage = 'en';
const ONE_YEAR_SECONDS = 31_536_000;

/** Strict allowlist check: only the exact strings `hi` / `en` (case-insensitive, trimmed) pass. */
export function asLanguage(value: unknown): AppLanguage | null {
  if (typeof value !== 'string') return null;
  const normalized = value.trim().toLowerCase();
  return normalized === 'hi' || normalized === 'en' ? normalized : null;
}

/** Maps a BCP 47 tag such as `hi-IN` or `en_GB` to a supported language by its base subtag. */
export function languageFromTag(tag: unknown): AppLanguage | null {
  if (typeof tag !== 'string') return null;
  return asLanguage(tag.split(/[-_]/)[0]);
}

/** First supported language in the browser's preference list (which mirrors the OS language when unset). */
export function languageFromNavigator(languages: readonly string[] | null | undefined, language?: string | null): AppLanguage | null {
  const tags = languages && languages.length ? languages : language ? [language] : [];
  for (const tag of tags) {
    const match = languageFromTag(tag);
    if (match) return match;
  }
  return null;
}

/** Reads one cookie value from a `document.cookie` string. */
export function readCookie(cookieString: string, name: string): string | null {
  for (const part of cookieString.split(';')) {
    const index = part.indexOf('=');
    if (index < 0) continue;
    if (part.slice(0, index).trim() !== name) continue;
    try { return decodeURIComponent(part.slice(index + 1).trim()); }
    catch { return null; }
  }
  return null;
}

/** Reads the legacy language field out of this app's stored preferences JSON. */
export function legacyLanguage(storedPreferences: string | null): AppLanguage | null {
  if (!storedPreferences) return null;
  try {
    const parsed: unknown = JSON.parse(storedPreferences);
    return parsed && typeof parsed === 'object' ? asLanguage((parsed as { language?: unknown }).language) : null;
  } catch {
    return null;
  }
}

export interface LanguageSources {
  cookie: string | null;
  legacy: string | null;
  languages: readonly string[] | null | undefined;
  language?: string | null;
  siteDefault?: string | null;
}

export interface ResolvedLanguage {
  language: AppLanguage;
  /** True when the visitor chose it (cookie or legacy key), false when it came from the browser or a default. */
  explicit: boolean;
  source: 'cookie' | 'legacy' | 'browser' | 'default';
}

export function resolveLanguage(sources: LanguageSources): ResolvedLanguage {
  const cookie = asLanguage(sources.cookie);
  if (cookie) return { language: cookie, explicit: true, source: 'cookie' };
  const legacy = asLanguage(sources.legacy);
  if (legacy) return { language: legacy, explicit: true, source: 'legacy' };
  const browser = languageFromNavigator(sources.languages, sources.language);
  if (browser) return { language: browser, explicit: false, source: 'browser' };
  return { language: asLanguage(sources.siteDefault) ?? DEFAULT_LANGUAGE, explicit: false, source: 'default' };
}

/**
 * Builds the `ks_lang` cookie string. The cookie is shared across `*.keshavsingh.in` only when the
 * page is actually served from that domain; anywhere else (localhost, previews) it stays host-only.
 */
export function languageCookie(language: AppLanguage, hostname: string, protocol: string): string {
  const host = hostname.toLowerCase();
  const shared = host === 'keshavsingh.in' || host.endsWith('.keshavsingh.in');
  const parts = [`${LANGUAGE_COOKIE}=${language}`, 'path=/', `max-age=${ONE_YEAR_SECONDS}`, 'SameSite=Lax'];
  if (shared) parts.push('Domain=.keshavsingh.in');
  if (protocol === 'https:') parts.push('Secure');
  return parts.join('; ');
}

/** Intl locale used for dates, numbers and currency. */
export function intlLocale(language: AppLanguage): string {
  return language === 'hi' ? 'hi-IN' : 'en-IN';
}
