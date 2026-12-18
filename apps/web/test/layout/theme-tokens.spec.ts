// @vitest-environment node
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

const layoutDir = fileURLToPath(new URL('../../src/core/layout/', import.meta.url));
const themeCss = readFileSync(`${layoutDir}theme.css`, 'utf8');
const layoutCss = readFileSync(`${layoutDir}layout.css`, 'utf8');

/** Reads every `--app-<name>: #rrggbb;` declaration, so the CSS stays the only source of the colors. */
function readTokens(css: string): Map<string, string> {
  const tokens = new Map<string, string>();
  for (const match of css.matchAll(/--app-([a-z-]+):\s*(#[0-9a-f]{6});/gi)) {
    const [, name, hex] = match;
    if (name !== undefined && hex !== undefined) {
      tokens.set(name, hex.toLowerCase());
    }
  }
  return tokens;
}

function channel(hexPair: string): number {
  const value = parseInt(hexPair, 16) / 255;
  return value <= 0.03928 ? value / 12.92 : Math.pow((value + 0.055) / 1.055, 2.4);
}

/** Relative luminance as defined by WCAG 2.x. */
function luminance(hex: string): number {
  const r = channel(hex.slice(1, 3));
  const g = channel(hex.slice(3, 5));
  const b = channel(hex.slice(5, 7));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio between two colors, from 1 to 21. */
function contrast(a: string, b: string): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (light + 0.05) / (dark + 0.05);
}

const WHITE = '#ffffff';
const TEXT_TOKENS = ['navy', 'navy-deep', 'navy-ink', 'red', 'green', 'ink'];

describe('theme color tokens', () => {
  const tokens = readTokens(themeCss);

  it('defines every role the components rely on', () => {
    for (const name of [...TEXT_TOKENS, 'gold', 'surface']) {
      expect(tokens.has(name), `missing --app-${name}`).toBe(true);
    }
  });

  it('keeps every text token at least 4.5:1 on the page background', () => {
    const failing = TEXT_TOKENS.map((name) => ({
      name,
      ratio: contrast(tokens.get(name) ?? '#000000', WHITE),
    })).filter(({ ratio }) => ratio < 4.5);

    expect(failing).toEqual([]);
  });

  it('keeps navy text readable on the gold highlight', () => {
    const ratio = contrast(tokens.get('navy') ?? '#ffffff', tokens.get('gold') ?? '#000000');

    expect(ratio).toBeGreaterThanOrEqual(4.5);
  });

  it('keeps gold text readable on the deep navy of the home hero', () => {
    const ratio = contrast(tokens.get('gold') ?? '#000000', tokens.get('navy-deep') ?? '#ffffff');

    expect(ratio).toBeGreaterThanOrEqual(4.5);
  });

  it('does not use gold as text on white, where it is too weak', () => {
    const ratio = contrast(tokens.get('gold') ?? '#000000', WHITE);

    expect(ratio).toBeLessThan(3);
  });

  it('maps the Bootstrap primary to the navy role', () => {
    expect(themeCss).toMatch(/--bs-primary:\s*var\(--app-navy\);/);
  });

  it('keeps brand colors out of layout.css, which uses the tokens instead', () => {
    const tokens = readTokens(themeCss);
    const brandHex = [...tokens.values()].filter((hex) => hex !== WHITE);

    const found = brandHex.filter((hex) => layoutCss.toLowerCase().includes(hex));

    expect(found).toEqual([]);
  });
});
