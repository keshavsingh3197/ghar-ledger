import { DeliveryPeriod } from './models/daily-entry.models';
import { HouseholdTransactionType } from './models/household-transaction.models';
import { EN, HI, TranslationKey } from './i18n/translations';

/**
 * Spreadsheet headers and values are written in the visitor's language, so imports accept both the
 * English and the Hindi spelling of every column and of the fixed values (type, period, category).
 */
export function cellValue(row: Record<string, unknown>, column: TranslationKey): unknown {
  for (const header of [EN[column], EN[column].toLowerCase(), HI[column]]) {
    const value = row[header];
    if (value !== undefined && value !== null && value !== '') return value;
  }
  return undefined;
}

function normalized(value: unknown): string {
  return String(value ?? '').trim().toLowerCase();
}

export function parsePeriod(value: unknown): DeliveryPeriod {
  const text = normalized(value);
  if (text === 'morning' || text === 'am' || text === HI['period.Morning']) return 'Morning';
  if (text === 'evening' || text === 'pm' || text === HI['period.Evening']) return 'Evening';
  return 'Anytime';
}

export function parseType(value: unknown): HouseholdTransactionType {
  const text = normalized(value);
  return text === 'income' || text === HI['type.Income'] ? 'Income' : 'Expense';
}

const CATEGORY_PREFIX = 'category.';

/**
 * Maps an English or Hindi category label back to the stored (English) category value. Free-text
 * categories that match no built-in label are kept as typed.
 */
export function canonicalCategory(value: string): string {
  const text = value.trim();
  const lower = text.toLowerCase();
  for (const key of Object.keys(EN) as TranslationKey[]) {
    if (!key.startsWith(CATEGORY_PREFIX)) continue;
    if (EN[key].toLowerCase() === lower || HI[key] === text) return key.slice(CATEGORY_PREFIX.length);
  }
  return text;
}
