import { describe, expect, it } from 'vitest';
import { HEX_COLOR_PATTERN, SLUG_PATTERN } from '../../src/baseball/index.js';

describe('SLUG_PATTERN', () => {
  it.each(['ab', 'aluminum-2026', '2da-fuerza', 'a1-b2-c3', 'a'.repeat(60), 'a-b'])('accepts %s', (slug) => {
    expect(SLUG_PATTERN.test(slug)).toBe(true);
  });

  it.each(['a', 'a'.repeat(61), '-ab', 'ab-', 'a--b', 'Aluminum', 'Ab', 'a_b', 'a b', 'ñu', ''])(
    'rejects "%s"',
    (slug) => {
      expect(SLUG_PATTERN.test(slug)).toBe(false);
    },
  );
});

describe('HEX_COLOR_PATTERN', () => {
  it.each(['#000000', '#ffffff', '#1a2B3c'])('accepts %s', (color) => {
    expect(HEX_COLOR_PATTERN.test(color)).toBe(true);
  });

  it.each(['000000', '#fff', '#1234567', '#gggggg', '#GGGGGG', 'red', '#12345'])('rejects %s', (color) => {
    expect(HEX_COLOR_PATTERN.test(color)).toBe(false);
  });
});
