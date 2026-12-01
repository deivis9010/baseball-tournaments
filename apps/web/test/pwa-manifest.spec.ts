// @vitest-environment node
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

interface ManifestIcon {
  src: string;
  sizes: string;
  type: string;
  purpose: string;
}

interface WebManifest {
  name: string;
  short_name: string;
  description: string;
  lang: string;
  start_url: string;
  scope: string;
  display: string;
  theme_color: string;
  background_color: string;
  icons: ManifestIcon[];
}

const webRoot = fileURLToPath(new URL('..', import.meta.url));
const publicDir = `${webRoot}public`;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function toIcon(value: unknown): ManifestIcon {
  if (!isRecord(value)) {
    throw new Error('Manifest icon is not an object');
  }
  const { src, sizes, type, purpose } = value;
  if (typeof src !== 'string' || typeof sizes !== 'string' || typeof type !== 'string') {
    throw new Error('Manifest icon needs string src, sizes and type');
  }
  return { src, sizes, type, purpose: typeof purpose === 'string' ? purpose : 'any' };
}

function requireString(record: Record<string, unknown>, field: string): string {
  const value = record[field];
  if (typeof value !== 'string' || value === '') {
    throw new Error(`Manifest field "${field}" must be a non-empty string`);
  }
  return value;
}

function toManifest(value: unknown): WebManifest {
  if (!isRecord(value)) {
    throw new Error('Manifest is not an object');
  }
  const icons = value.icons;
  if (!Array.isArray(icons)) {
    throw new Error('Manifest field "icons" must be an array');
  }
  return {
    name: requireString(value, 'name'),
    short_name: requireString(value, 'short_name'),
    description: requireString(value, 'description'),
    lang: requireString(value, 'lang'),
    start_url: requireString(value, 'start_url'),
    scope: requireString(value, 'scope'),
    display: requireString(value, 'display'),
    theme_color: requireString(value, 'theme_color'),
    background_color: requireString(value, 'background_color'),
    icons: icons.map(toIcon),
  };
}

function readManifest(): WebManifest {
  const parsed: unknown = JSON.parse(readFileSync(`${publicDir}/manifest.webmanifest`, 'utf8'));
  return toManifest(parsed);
}

function publicPath(href: string): string {
  return `${publicDir}${href}`;
}

/** Width and height from the IHDR chunk, which always follows the 8-byte PNG signature. */
function pngSize(path: string): { width: number; height: number } {
  const bytes = readFileSync(path);
  const signature = bytes.subarray(0, 8).toString('hex');
  if (signature !== '89504e470d0a1a0a' || bytes.subarray(12, 16).toString('ascii') !== 'IHDR') {
    throw new Error(`${path} is not a PNG`);
  }
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
}

function readIndexHtml(): string {
  return readFileSync(`${webRoot}index.html`, 'utf8');
}

function attributeOf(html: string, tagPattern: RegExp, attribute: string): string | undefined {
  const tag = tagPattern.exec(html)?.[0];
  if (tag === undefined) {
    return undefined;
  }
  return new RegExp(`${attribute}="([^"]*)"`).exec(tag)?.[1];
}

describe('web app manifest', () => {
  it('declares the fields needed to install the app', () => {
    const manifest = readManifest();

    expect(manifest).toMatchObject({
      name: 'Pokbol',
      short_name: 'Pokbol',
      lang: 'es',
      start_url: '/',
      scope: '/',
      display: 'standalone',
    });
    expect(manifest.theme_color).toMatch(/^#[0-9a-f]{6}$/i);
    expect(manifest.background_color).toMatch(/^#[0-9a-f]{6}$/i);
  });

  it('points every icon to an existing PNG in public', () => {
    const { icons } = readManifest();

    const missing = icons.filter((icon) => !existsSync(publicPath(icon.src)));

    expect(icons.length).toBeGreaterThan(0);
    expect(missing).toEqual([]);
  });

  it('declares icon sizes that match the real PNG dimensions', () => {
    const { icons } = readManifest();

    const mismatches = icons.filter((icon) => {
      const { width, height } = pngSize(publicPath(icon.src));
      return icon.type !== 'image/png' || icon.sizes !== `${String(width)}x${String(height)}`;
    });

    expect(mismatches).toEqual([]);
  });

  it('includes 192 and 512 any-purpose icons and a 512 maskable icon', () => {
    const { icons } = readManifest();

    const has = (sizes: string, purpose: string): boolean =>
      icons.some((icon) => icon.sizes === sizes && icon.purpose.split(' ').includes(purpose));

    expect(has('192x192', 'any')).toBe(true);
    expect(has('512x512', 'any')).toBe(true);
    expect(has('512x512', 'maskable')).toBe(true);
  });

  it('gives each icon a single purpose so maskable art is never shown unmasked', () => {
    const { icons } = readManifest();

    const combined = icons.filter((icon) => icon.purpose.trim().split(/\s+/).length !== 1);

    expect(combined).toEqual([]);
  });
});

describe('index.html PWA links', () => {
  it('links the manifest', () => {
    const html = readIndexHtml();

    const href = attributeOf(html, /<link[^>]*rel="manifest"[^>]*>/, 'href');

    expect(href).toBe('/manifest.webmanifest');
  });

  it('uses the manifest theme color', () => {
    const html = readIndexHtml();
    const manifest = readManifest();

    const themeColor = attributeOf(html, /<meta[^>]*name="theme-color"[^>]*>/, 'content');

    expect(themeColor?.toLowerCase()).toBe(manifest.theme_color.toLowerCase());
  });

  it('links an apple touch icon of 180 px that exists', () => {
    const html = readIndexHtml();

    const href = attributeOf(html, /<link[^>]*rel="apple-touch-icon"[^>]*>/, 'href') ?? '';

    expect(href).toBe('/apple-touch-icon.png');
    expect(pngSize(publicPath(href))).toEqual({ width: 180, height: 180 });
  });

  it('links an SVG favicon that exists', () => {
    const html = readIndexHtml();

    const href = attributeOf(html, /<link[^>]*rel="icon"[^>]*>/, 'href') ?? '';

    expect(href).toBe('/favicon.svg');
    expect(existsSync(publicPath(href))).toBe(true);
  });
});
