import { ApiError } from './api-error';
import { ERROR_CODES } from './error-codes';
import { isErrorResponse } from './is-error-response';

export type QueryParams = Readonly<Record<string, string | number | boolean | undefined>>;

export interface RequestOptions {
  /** Query string values; `undefined` entries are skipped. */
  readonly query?: QueryParams;
  /** Cancels the request (for example on unmount). The abort error is re-thrown as is. */
  readonly signal?: AbortSignal;
}

export interface BodyRequestOptions extends RequestOptions {
  /** Sent as JSON. When absent, no body and no `Content-Type` are sent. */
  readonly body?: unknown;
}

// TODO(H4): type the responses with the contracts package; until then callers narrow `unknown`.
export interface HttpClient {
  get(path: string, options?: RequestOptions): Promise<unknown>;
  post(path: string, options?: BodyRequestOptions): Promise<unknown>;
  put(path: string, options?: BodyRequestOptions): Promise<unknown>;
  patch(path: string, options?: BodyRequestOptions): Promise<unknown>;
  delete(path: string, options?: RequestOptions): Promise<unknown>;
}

export interface HttpClientConfig {
  /** Validated base URL (see `core/config/env.ts`), for example `/api`. */
  readonly baseUrl: string;
  readonly fetchFn?: typeof fetch;
}

type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

const REQUEST_ID_HEADER = 'x-request-id';

/**
 * Rejects anything but a same-origin path: an absolute URL, `//host` or a backslash (read as `/` by
 * browsers) could send the session cookie to another origin. `?` and `#` belong in `options.query`.
 * It is a programming error, so it throws a plain `Error`, not an `ApiError`.
 */
function assertRelativePath(path: string): void {
  if (!path.startsWith('/') || path.startsWith('//') || /[\\?#\s]/.test(path)) {
    throw new Error('HTTP client paths must be relative and start with a single "/", without "?", "#" or "\\".');
  }
}

function buildUrl(baseUrl: string, path: string, query: QueryParams | undefined): string {
  assertRelativePath(path);
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query ?? {})) {
    if (value !== undefined) {
      params.append(key, String(value));
    }
  }
  const search = params.toString();
  return `${baseUrl.replace(/\/+$/, '')}${path}${search === '' ? '' : `?${search}`}`;
}

function isJsonContentType(contentType: string | null): boolean {
  const mediaType = (contentType ?? '').replace(/;.*$/s, '').trim().toLowerCase();
  return mediaType === 'application/json' || mediaType.endsWith('+json');
}

function parseJson(text: string): { ok: true; value: unknown } | { ok: false } {
  try {
    return { ok: true, value: JSON.parse(text) as unknown };
  } catch {
    return { ok: false };
  }
}

function isAbort(error: unknown, signal: AbortSignal | undefined): boolean {
  // A caller-provided reason (or `AbortSignal.timeout`) is rejected as is, not as `AbortError`.
  return signal?.aborted === true || (error instanceof Error && error.name === 'AbortError');
}

function toNetworkError(error: unknown, signal: AbortSignal | undefined): unknown {
  if (isAbort(error, signal)) {
    return error;
  }
  if (error instanceof TypeError) {
    // The TypeError text is not kept: it may name hosts. No response, so status 0 and no request id.
    return new ApiError({ status: 0, code: ERROR_CODES.NETWORK_ERROR });
  }
  return error;
}

function unexpectedResponse(status: number, requestId: string | undefined): ApiError {
  return new ApiError({ status, code: ERROR_CODES.UNEXPECTED_RESPONSE, requestId });
}

/**
 * Turns a response into its parsed body or an `ApiError`. Never keeps the raw server text.
 * - 2xx with `204` or an empty body: `undefined`.
 * - 2xx JSON: the parsed body. 2xx that is not JSON (for example an HTML page from a proxy or an SPA
 *   fallback): `UNEXPECTED_RESPONSE`, because the caller expects data it can narrow.
 * - Other statuses: `ApiError` from a `{ code }` body, otherwise `UNEXPECTED_RESPONSE` with the status.
 */
function readResponse(response: Response, text: string): unknown {
  const requestId = response.headers.get(REQUEST_ID_HEADER) ?? undefined;
  if (response.ok) {
    if (response.status === 204 || text === '') {
      return undefined;
    }
    const parsed = isJsonContentType(response.headers.get('content-type')) ? parseJson(text) : { ok: false as const };
    if (!parsed.ok) {
      throw unexpectedResponse(response.status, requestId);
    }
    return parsed.value;
  }
  const parsed = parseJson(text);
  if (parsed.ok && isErrorResponse(parsed.value)) {
    throw ApiError.fromResponse(response.status, parsed.value, requestId);
  }
  throw unexpectedResponse(response.status, requestId);
}

/**
 * Creates the client every API call goes through. It always sends the cookies (`credentials:
 * 'include'`), so it only accepts same-origin paths below `baseUrl`. It never logs.
 */
export function createHttpClient({
  baseUrl,
  // Wrapped so `fetch` is always called on `globalThis`: an unbound `window.fetch` throws "Illegal invocation".
  fetchFn = (input, init) => globalThis.fetch(input, init),
}: HttpClientConfig): HttpClient {
  async function request(method: Method, path: string, options: BodyRequestOptions = {}): Promise<unknown> {
    const url = buildUrl(baseUrl, path, options.query);
    const headers: Record<string, string> = { Accept: 'application/json' };
    const init: RequestInit = { method, headers, credentials: 'include' };
    if (options.body !== undefined) {
      headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(options.body);
    }
    if (options.signal) {
      init.signal = options.signal;
    }

    let response: Response;
    let text: string;
    try {
      response = await fetchFn(url, init);
      text = await response.text();
    } catch (error: unknown) {
      throw toNetworkError(error, options.signal);
    }
    return readResponse(response, text);
  }

  return {
    get: (path, options) => request('GET', path, options),
    post: (path, options) => request('POST', path, options),
    put: (path, options) => request('PUT', path, options),
    patch: (path, options) => request('PATCH', path, options),
    delete: (path, options) => request('DELETE', path, options),
  };
}
