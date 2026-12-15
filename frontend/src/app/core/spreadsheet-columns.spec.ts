import { describe, expect, it } from 'vitest';
import { canonicalCategory, cellValue, parsePeriod, parseType } from './spreadsheet-columns';

describe('spreadsheet columns in either language', () => {
  it('reads English, lower-case English and Hindi headers', () => {
    expect(cellValue({ Amount: '120' }, 'col.amount')).toBe('120');
    expect(cellValue({ amount: '90' }, 'col.amount')).toBe('90');
    expect(cellValue({ 'राशि': '75' }, 'col.amount')).toBe('75');
    expect(cellValue({ Note: '' }, 'col.note')).toBeUndefined();
  });

  it('parses transaction types and delivery periods in both languages', () => {
    expect(parseType('Income')).toBe('Income');
    expect(parseType('आय')).toBe('Income');
    expect(parseType('खर्च')).toBe('Expense');
    expect(parsePeriod('सुबह')).toBe('Morning');
    expect(parsePeriod('PM')).toBe('Evening');
    expect(parsePeriod('कभी भी')).toBe('Anytime');
  });

  it('maps category labels back to the stored English value', () => {
    expect(canonicalCategory('किराना')).toBe('Groceries');
    expect(canonicalCategory('groceries')).toBe('Groceries');
    expect(canonicalCategory('Other income')).toBe('Other income');
    expect(canonicalCategory(' Pet food ')).toBe('Pet food');
  });
});
