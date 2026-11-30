import { describe, expect, it } from 'vitest';
import { nextSlug, SLUG_PATTERN, slugify } from '../slug';

describe('slugify', () => {
  it.each([
    ['About Us', 'about-us'],
    ['Fees & Payments 2027', 'fees-and-payments-2027'],
    ['  Head teacher’s welcome  ', 'head-teachers-welcome'],
    ['Élève — Café', 'eleve-cafe'],
    ['S.1 / S.2 Admissions', 's-1-s-2-admissions'],
    ['---', 'page'],
    ['ጤና ይስጥልኝ', 'page'],
  ])('%s → %s', (input, expected) => {
    expect(slugify(input)).toBe(expected);
    expect(slugify(input)).toMatch(SLUG_PATTERN);
  });

  it('keeps slugs within the database limit without a trailing hyphen', () => {
    const slug = slugify('word '.repeat(60));
    expect(slug.length).toBeLessThanOrEqual(120);
    expect(slug).toMatch(SLUG_PATTERN);
  });
});

describe('nextSlug', () => {
  it.each([
    ['fees', 'fees-2'],
    ['fees-2', 'fees-3'],
    ['term-1-fees-9', 'term-1-fees-10'],
  ])('%s → %s', (input, expected) => expect(nextSlug(input)).toBe(expected));
});
