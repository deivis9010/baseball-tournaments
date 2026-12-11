// @vitest-environment node
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { headersForPattern, parseHeadersFile } from '../../config/security-headers';

const webRoot = fileURLToPath(new URL('../..', import.meta.url));
const publicDir = `${webRoot}public`;

function readPublicHeaders(): string {
  return readFileSync(`${publicDir}/_headers`, 'utf8');
}

function directives(csp: string): Map<string, string> {
  const result = new Map<string, string>();
  for (const part of csp.split(';')) {
    const [name = '', ...values] = part.trim().split(/\s+/);
    if (name !== '') {
      result.set(name, values.join(' '));
    }
  }
  return result;
}

describe('parseHeadersFile', () => {
  it('reads the indented headers below each URL pattern', () => {
    const content = ['/*', '  X-One: a', '\tX-Two: b: c', '/assets/*', '    Cache-Control: no-store'].join('\n');

    const rules = parseHeadersFile(content);

    expect(rules).toEqual([
      { pattern: '/*', headers: { 'X-One': 'a', 'X-Two': 'b: c' } },
      { pattern: '/assets/*', headers: { 'Cache-Control': 'no-store' } },
    ]);
  });

  it('ignores comments, indented comments and blank lines with CRLF endings', () => {
    const content = ['# top comment', '', '/*', '  # header comment', '  X-One: a', '   ', '', '/b'].join('\r\n');

    const rules = parseHeadersFile(content);

    expect(rules).toEqual([
      { pattern: '/*', headers: { 'X-One': 'a' } },
      { pattern: '/b', headers: {} },
    ]);
  });

  it('joins a header repeated in the same rule with a comma, keeping the first name casing', () => {
    const content = ['/*', '  Link: </a.css>', '  link: </b.css>'].join('\n');

    const rules = parseHeadersFile(content);

    expect(headersForPattern(rules, '/*')).toEqual({ Link: '</a.css>, </b.css>' });
  });

  it('accepts an absolute https URL pattern', () => {
    const rules = parseHeadersFile('https://example.test/*\n  X-One: a');

    expect(rules[0]?.pattern).toBe('https://example.test/*');
  });

  it('rejects a header line before any URL pattern', () => {
    expect(() => parseHeadersFile('  X-One: a')).toThrow(/line 1: header before any URL pattern/);
  });

  it('rejects a URL pattern that does not start with a slash or https', () => {
    expect(() => parseHeadersFile('assets/*\n  X-One: a')).toThrow(/line 1: a URL pattern/);
  });

  it('rejects a header line without a colon', () => {
    expect(() => parseHeadersFile('/*\n  X-One a')).toThrow(/line 2: expected "Name: value"/);
  });

  it('rejects an invalid header name', () => {
    expect(() => parseHeadersFile('/*\n  X One: a')).toThrow(/line 2: invalid header/);
  });

  it('rejects an empty header value', () => {
    expect(() => parseHeadersFile('/*\n  X-One:   ')).toThrow(/line 2: invalid header/);
  });

  it('rejects detaching a header, which it does not support', () => {
    expect(() => parseHeadersFile('/*\n  ! X-One')).toThrow(/line 2: detaching headers is not supported/);
  });
});

describe('headersForPattern', () => {
  it('returns an empty object for a pattern without a rule', () => {
    expect(headersForPattern(parseHeadersFile('/*\n  X-One: a'), '/missing')).toEqual({});
  });
});

describe('public/_headers', () => {
  const rules = parseHeadersFile(readPublicHeaders());
  const siteHeaders = headersForPattern(rules, '/*');

  it('sends a Content-Security-Policy without unsafe sources', () => {
    const csp = siteHeaders['Content-Security-Policy'] ?? '';

    expect(csp).not.toBe('');
    expect(csp).not.toContain("'unsafe-inline'");
    expect(csp).not.toContain("'unsafe-eval'");
    expect(csp).not.toContain('*');
  });

  it('locks down framing, plugins, base URL and the script and style sources', () => {
    const csp = directives(siteHeaders['Content-Security-Policy'] ?? '');

    expect(csp.get('default-src')).toBe("'self'");
    expect(csp.get('script-src')).toBe("'self'");
    expect(csp.get('style-src')).toBe("'self'");
    expect(csp.get('frame-ancestors')).toBe("'none'");
    expect(csp.get('object-src')).toBe("'none'");
    expect(csp.get('base-uri')).toBe("'none'");
    expect(csp.has('upgrade-insecure-requests')).toBe(true);
  });

  it('sends the other security headers for every path', () => {
    expect(siteHeaders).toMatchObject({
      'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
      'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
      'Cross-Origin-Opener-Policy': 'same-origin',
      'X-Frame-Options': 'DENY',
      'X-Robots-Tag': 'noindex',
    });
  });

  it('does not ask for HSTS preload on a domain the project does not own', () => {
    expect(siteHeaders['Strict-Transport-Security']).not.toContain('preload');
  });

  it('caches the hashed build assets for a year as immutable', () => {
    expect(headersForPattern(rules, '/assets/*')).toEqual({
      'Cache-Control': 'public, max-age=31536000, immutable',
    });
  });

  it('stays within the Cloudflare Pages limits of 100 rules and 2,000 characters per line', () => {
    const lines = readPublicHeaders().split(/\r?\n/);

    const longLines = lines.filter((line) => line.length > 2000);

    expect(rules.length).toBeLessThanOrEqual(100);
    expect(longLines).toEqual([]);
  });

  it('sets no Cache-Control for every path, so the merged headers of /assets/* keep a single value', () => {
    const siteHeaderNames = Object.keys(siteHeaders).map((name) => name.toLowerCase());

    expect(siteHeaderNames).not.toContain('cache-control');
  });

  it('keeps the Pages SPA fallback: no top-level 404.html and no catch-all redirect', () => {
    expect(existsSync(`${publicDir}/404.html`)).toBe(false);
    expect(existsSync(`${publicDir}/_redirects`)).toBe(false);
  });
});

describe('index.html', () => {
  const html = readFileSync(`${webRoot}index.html`, 'utf8');

  it('has no inline script, inline style or inline event handler, which the CSP would block', () => {
    const inlineScripts = [...html.matchAll(/<script\b([^>]*)>/gi)].filter((match) => !/\bsrc=/i.test(match[1] ?? ''));

    expect(inlineScripts).toEqual([]);
    expect(html).not.toMatch(/<style\b/i);
    expect(html).not.toMatch(/\sstyle=/i);
    expect(html).not.toMatch(/\son[a-z]+=/i);
  });
});
