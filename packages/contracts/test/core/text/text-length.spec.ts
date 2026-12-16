import { describe, expect, it } from 'vitest';
import { textLength } from '../../../src/core/index.js';

describe('textLength', () => {
  it.each([
    ['an empty text', '', 0],
    ['ASCII', 'Liga 5', 6],
    ['precomposed accents', 'Mérida', 6],
    ['a decomposed accent (letter plus combining mark)', 'e\u0301', 2],
    ['an emoji inside the BMP', '⚾', 1],
    ['an astral emoji (a surrogate pair)', '\u{1F600}', 1],
    ['a heart with a variation selector', '\u2764\uFE0F', 2],
    ['a ZWJ family sequence', '\u{1F468}\u200D\u{1F469}\u200D\u{1F467}', 5],
  ])('counts %s in code points', (_label, value, expected) => {
    expect(textLength(value)).toBe(expected);
    expect(textLength(value)).toBe(Array.from(value).length);
  });

  it('counts 60 astral emoji as 60, while their UTF-16 length is 120', () => {
    const value = '\u{1F600}'.repeat(60);

    expect(textLength(value)).toBe(60);
    expect(value.length).toBe(120);
  });

  it('counts a lone surrogate as one code point', () => {
    expect(textLength('\uD83D')).toBe(1);
  });
});
