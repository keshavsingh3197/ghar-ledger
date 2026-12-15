import { describe, expect, it } from 'vitest';
import { interpolate } from './i18n.service';
import { EN, HI, TranslationKey } from './translations';

const placeholders = (value: string) => [...value.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort();
const keys = Object.keys(EN) as TranslationKey[];

describe('translations', () => {
  it('has exactly the same keys in English and Hindi', () => {
    expect(Object.keys(HI).sort()).toEqual([...keys].sort());
  });

  it('has a non-empty value for every key in both languages', () => {
    for (const key of keys) {
      expect(EN[key].trim(), `en ${key}`).not.toBe('');
      expect(HI[key].trim(), `hi ${key}`).not.toBe('');
    }
  });

  it('uses the same placeholders in both languages', () => {
    for (const key of keys) expect(placeholders(HI[key]), key).toEqual(placeholders(EN[key]));
  });

  it('writes Hindi in Devanagari (no untranslated English sentences)', () => {
    // Keys whose Hindi value legitimately has no Devanagari (separators, pure format strings).
    const formatOnly = new Set<TranslationKey>(['common.listSeparator', 'vendor.perUnit', 'vendor.rateRange']);
    for (const key of keys) {
      if (formatOnly.has(key)) continue;
      expect(HI[key], key).toMatch(/[ऀ-ॿ]/);
    }
  });

  it('keeps every plural pair complete', () => {
    for (const key of keys) {
      if (key.endsWith('.one')) expect(keys, key).toContain(key.replace(/\.one$/, '.other'));
      if (key.endsWith('.other')) expect(keys, key).toContain(key.replace(/\.other$/, '.one'));
    }
  });

  it('fills placeholders and leaves unknown ones visible', () => {
    expect(interpolate('{count} records from {file}', { count: 2, file: 'a.csv' })).toBe('2 records from a.csv');
    expect(interpolate('Hello {name}', {})).toBe('Hello {name}');
  });
});
