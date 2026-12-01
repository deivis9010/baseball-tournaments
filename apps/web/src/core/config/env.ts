// The only module that reads `import.meta.env`. Everything in it is public (bundled into the JS),
// so it must never hold secrets.

const DEFAULT_API_BASE_URL = '/api';
const INVALID_BASE_URL = 'Invalid VITE_API_BASE_URL: use a path like "/api" or an http(s) URL.';

function withoutTrailingSlashes(value: string): string {
  return value.replace(/\/+$/, '');
}

/**
 * Validates the API base URL: either a same-origin path starting with a single `/` or an absolute
 * http(s) URL without credentials, query or hash. Returns it without trailing slashes (`/` becomes
 * `''`, the origin root). Throws on any other value so a bad build fails at startup.
 */
export function parseApiBaseUrl(raw: string | undefined): string {
  if (raw === undefined || raw === '') {
    return DEFAULT_API_BASE_URL;
  }
  if (raw.startsWith('/')) {
    // `//host` is protocol-relative and a backslash is read as `/` by browsers: both leave the origin.
    if (raw.startsWith('//') || raw.includes('\\') || /[\s?#]/.test(raw)) {
      throw new Error(INVALID_BASE_URL);
    }
    return withoutTrailingSlashes(raw);
  }
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error(INVALID_BASE_URL);
  }
  const isHttp = url.protocol === 'http:' || url.protocol === 'https:';
  if (!isHttp || url.username !== '' || url.password !== '' || url.search !== '' || url.hash !== '') {
    throw new Error(INVALID_BASE_URL);
  }
  return withoutTrailingSlashes(`${url.origin}${url.pathname}`);
}

export const env = {
  apiBaseUrl: parseApiBaseUrl(import.meta.env.VITE_API_BASE_URL),
} as const;
