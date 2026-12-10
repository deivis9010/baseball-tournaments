import { CSRF_HEADER_NAME, CSRF_HEADER_VALUE } from '@baseball-tournaments/contracts/core';

import type { AccessTokenStore } from '../session/access-token-store';
import { ApiError } from './api-error';
import { WEB_ERROR_CODES } from './error-codes';
import { parseErrorResponse } from './is-error-response';

export type QueryParams = Readonly<Record<string, string | number | boolean | undefined>>;

export interface RequestOptions {
  /** Query string values; `undefined` entries are skipped. */
  readonly query?: QueryParams;
  /** Cancels the request (for example on unmount). The abort error is re-thrown as is. */
  readonly signal?: AbortSignal;
  /**
   * When `true`, a `401` is thrown as is: no session refresh, no retry and no expiry. For a request
   * sent while the caller holds the session refresh lock, where a refresh would wait for that same
   * lock forever. The caller handles the `401` itself, after releasing the lock.
   */
  readonly skipSessionRefresh?: boolean;
}

export interface BodyRequestOptions extends RequestOptions {
  /** Sent as JSON. When absent, no body and no `Content-Type` are sent. */
  readonly body?: unknown;
}

/**
 * Responses stay `unknown` on purpose: callers narrow them with a guard typed from the contracts
 * package (as `isValidationErrorDetails` does for error details). A generic `get<T>()` would be an
 * unchecked cast of untrusted network data, so the client does not offer one.
 */
export interface HttpClient {
  get(path: string, options?: RequestOptions): Promise<unknown>;
  post(path: string, options?: BodyRequestOptions): Promise<unknown>;
  put(path: string, options?: BodyRequestOptions): Promise<unknown>;
  patch(path: string, options?: BodyRequestOptions): Promise<unknown>;
  delete(path: string, options?: RequestOptions): Promise<unknown>;
}

/**
 * Session handling of the client. Without it, the client sends no `Authorization` header and never
 * refreshes. Grouped so a client cannot be half configured (for example a refresh without a store).
 */
export interface HttpClientSession {
  /**
   * In-memory access token, sent as `Authorization: Bearer`. Updated after a refresh, expired when it
   * fails. While it is expired, a `401` is thrown as is, without a refresh, until a new token is set.
   */
  readonly tokenStore: AccessTokenStore;
  /**
   * Gets a new access token, or `null` when the session is lost. Pass it through a refresh
   * coordinator so concurrent `401`s share one refresh; `generation` is the store generation the
   * caller belongs to, so the coordinator shares a refresh only within one session. A rejection with
   * a transient `ApiError` (see `isTransientRefreshFailure`) is thrown to the caller without ending
   * the session; any other rejection is treated as `null`.
   */
  readonly refreshSession: (generation: number) => Promise<string | null>;
  /** Called once when the session cannot be renewed; not again until a new token is set. */
  readonly onSessionExpired?: () => void;
  /**
   * Tells whether a path is a session endpoint (login, refresh, logout, password reset), whose `401`
   * never triggers a refresh. Default: none.
   */
  readonly isAuthRequest?: (path: string) => boolean;
}

export interface HttpClientConfig {
  /** Validated base URL (see `core/config/env.ts`), for example `/api`. */
  readonly baseUrl: string;
  readonly fetchFn?: typeof fetch;
  readonly session?: HttpClientSession;
}

type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

const REQUEST_ID_HEADER = 'x-request-id';

/** Placeholder origin to resolve a path base URL; only used to compare origins and paths. */
const RESOLVE_ORIGIN = 'http://resolve.invalid';

const INVALID_PATH = 'HTTP client paths must be relative, start with a single "/" and stay below the base URL.';

/** A `.` or `..` segment, also percent-encoded (`%2e`), which URL parsers resolve as a dot segment. */
const DOT_SEGMENT = /(?:^|\/)(?:\.|%2e){1,2}(?:\/|$)/i;

/** Whitespace, C0 control characters and DEL: the URL parser strips or drops them, changing the path. */
// eslint-disable-next-line no-control-regex -- control characters are exactly what this rejects.
const UNSAFE_PATH_CHARS = /[\\?#\s\x00-\x1f\x7f]/;

/**
 * Rejects anything but a same-origin path: an absolute URL, `//host` or a backslash (read as `/` by
 * browsers) could send the session cookie to another origin, and a dot segment could leave the base
 * path. Control characters are rejected because the URL parser strips them (`/..\u0001` becomes
 * `/..`). `?` and `#` belong in `options.query`. It is a programming error, so it throws a plain
 * `Error`, not an `ApiError`.
 */
function assertRelativePath(path: string): void {
  if (!path.startsWith('/') || path.startsWith('//') || UNSAFE_PATH_CHARS.test(path) || DOT_SEGMENT.test(path)) {
    throw new Error(INVALID_PATH);
  }
}

/** Second line of defense: the resolved URL keeps the base origin and stays below the base path. */
function assertBelowBase(base: string, url: string): void {
  const resolvedBase = new URL(`${base}/`, RESOLVE_ORIGIN);
  const resolved = new URL(url, RESOLVE_ORIGIN);
  if (resolved.origin !== resolvedBase.origin || !resolved.pathname.startsWith(resolvedBase.pathname)) {
    throw new Error(INVALID_PATH);
  }
}

function buildUrl(baseUrl: string, path: string, query: QueryParams | undefined): string {
  assertRelativePath(path);
  const base = baseUrl.replace(/\/+$/, '');
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query ?? {})) {
    if (value !== undefined) {
      params.append(key, String(value));
    }
  }
  const search = params.toString();
  const url = `${base}${path}${search === '' ? '' : `?${search}`}`;
  assertBelowBase(base, url);
  return url;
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
    return new ApiError({ status: 0, code: WEB_ERROR_CODES.NETWORK_ERROR });
  }
  return error;
}

function unexpectedResponse(status: number, requestId: string | undefined): ApiError {
  return new ApiError({ status, code: WEB_ERROR_CODES.UNEXPECTED_RESPONSE, requestId });
}

/**
 * Turns a response into its parsed body or an `ApiError`. Never keeps the raw server text.
 * - 2xx with `204` or an empty body: `undefined`.
 * - 2xx JSON: the parsed body. 2xx that is not JSON, or has a body without `Content-Type` (for
 *   example an HTML page from a proxy or an SPA fallback): `UNEXPECTED_RESPONSE`, because the caller
 *   expects data it can narrow.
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
  const errorBody = parsed.ok ? parseErrorResponse(parsed.value) : undefined;
  if (errorBody !== undefined) {
    throw ApiError.fromResponse(response.status, errorBody, requestId);
  }
  throw unexpectedResponse(response.status, requestId);
}

/** A `401`, or the API code for a missing or expired session. */
function isUnauthenticated(error: unknown): boolean {
  return error instanceof ApiError && (error.status === 401 || error.code === WEB_ERROR_CODES.UNAUTHENTICATED);
}

/**
 * A refresh failure that says nothing about the session: no response (`NETWORK_ERROR`, status `0`),
 * throttling (`429`) or a server or proxy error (`5xx`). The refresh cookie may still be valid, so the
 * session is kept and the error is thrown to the caller; a later `401` tries the refresh again. Ending
 * the session here would sign out a user at the field on every dropped connection.
 */
export function isTransientRefreshFailure(error: unknown): error is ApiError {
  return error instanceof ApiError && (error.status === 0 || error.status === 429 || error.status >= 500);
}

type RefreshOutcome =
  | { readonly kind: 'settled'; readonly token: string | null }
  | { readonly kind: 'unavailable'; readonly error: ApiError };

/** An abort or a timeout (`AbortSignal.timeout`) of the refresh: no answer about the session. */
function isAbortOrTimeout(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) {
    return false;
  }
  // Read by name: a `DOMException` is not an `Error` instance in every runtime.
  const { name } = error as { name?: unknown };
  return name === 'AbortError' || name === 'TimeoutError';
}

async function settle(refresh: Promise<string | null>): Promise<RefreshOutcome> {
  try {
    return { kind: 'settled', token: await refresh };
  } catch (error: unknown) {
    if (isTransientRefreshFailure(error)) {
      return { kind: 'unavailable', error };
    }
    if (isAbortOrTimeout(error)) {
      // The refresh was cut before any answer: like a dropped connection, the session is kept.
      return { kind: 'unavailable', error: new ApiError({ status: 0, code: WEB_ERROR_CODES.NETWORK_ERROR }) };
    }
    // Fail closed: any other failure (a 403, a bug) means the session is lost. The reason is not kept.
    return { kind: 'settled', token: null };
  }
}

interface PreparedRequest {
  readonly method: Method;
  readonly url: string;
  /** A JSON string, so the same body can be sent again on a retry. */
  readonly body: string | undefined;
  readonly signal: AbortSignal | undefined;
}

/**
 * Creates the client every API call goes through. It always sends the cookies (`credentials:
 * 'include'`), so it only accepts same-origin paths below `baseUrl`. Every request carries the CSRF
 * header (`X-Requested-With: fetch`): the cookie endpoints require it and a cross-site form cannot set
 * it. It never logs.
 *
 * With a `session`, it sends the access token and, on a `401`, refreshes the session once and retries
 * the request once with the new token. If the refresh yields no token, or the retry gets a `401`
 * again, it expires the session (clears the token, calls `onSessionExpired` once) and throws the
 * original `401` error. A transient refresh failure (`isTransientRefreshFailure`) is thrown as is and
 * keeps the session. While expired, `401`s are thrown without a refresh until a new token is set.
 *
 * A request is retried only within the session generation it was sent in. If the session ends
 * (logout or expiry) while the request or its refresh is in flight, the original `401` is thrown and
 * nothing it gets back is stored, even when a new login (maybe of another user) has started
 * meanwhile: a request is never replayed with another identity.
 *
 * Every method is retried, `POST` included: the API checks the access token before any handler runs,
 * so a `401` means nothing was done and the single retry cannot apply a change twice.
 */
export function createHttpClient({
  baseUrl,
  // Wrapped so `fetch` is always called on `globalThis`: an unbound `window.fetch` throws "Illegal invocation".
  fetchFn = (input, init) => globalThis.fetch(input, init),
  session,
}: HttpClientConfig): HttpClient {
  async function send({ method, url, body, signal }: PreparedRequest, token: string | null): Promise<unknown> {
    // Built here, never from caller options, so callers cannot set or override any header.
    const headers: Record<string, string> = { Accept: 'application/json', [CSRF_HEADER_NAME]: CSRF_HEADER_VALUE };
    const init: RequestInit = { method, headers, credentials: 'include' };
    if (token !== null && token !== '') {
      headers.Authorization = `Bearer ${token}`;
    }
    if (body !== undefined) {
      headers['Content-Type'] = 'application/json';
      init.body = body;
    }
    if (signal) {
      init.signal = signal;
    }

    let response: Response;
    let text: string;
    try {
      response = await fetchFn(url, init);
      text = await response.text();
    } catch (error: unknown) {
      throw toNetworkError(error, signal);
    }
    return readResponse(response, text);
  }

  /**
   * Generation in which each refresh promise started. A coordinator hands the same promise to every
   * caller that joins it, so a caller that joined later still learns which session the refresh
   * belongs to, even if `refreshSession` shares refreshes across generations.
   */
  const refreshStarts = new WeakMap<Promise<string | null>, number>();

  /** Asks for a refresh and tells in which generation it started (the caller's, unless it joined an older one). */
  function startRefresh(
    activeSession: HttpClientSession,
    generation: number,
  ): { result: Promise<RefreshOutcome>; startGeneration: number } {
    let promise: Promise<string | null>;
    try {
      promise = activeSession.refreshSession(generation);
    } catch {
      // Fail closed, like a rejection: a refresh that throws synchronously means the session is lost.
      return { result: Promise.resolve({ kind: 'settled', token: null }), startGeneration: generation };
    }
    const startGeneration = refreshStarts.get(promise) ?? generation;
    refreshStarts.set(promise, startGeneration);
    return { result: settle(promise), startGeneration };
  }

  /**
   * Expires the session and notifies. Called only while the generation is the one the request saw
   * and the store is not expired, and `expire()` changes the generation, so every other request of
   * that session drops out on its generation check: N failed requests notify once. As defense in
   * depth it notifies only when `expire()` reports that this call ended the session.
   */
  function expire(activeSession: HttpClientSession): void {
    if (activeSession.tokenStore.expire()) {
      activeSession.onSessionExpired?.();
    }
  }

  async function request(method: Method, path: string, options: BodyRequestOptions = {}): Promise<unknown> {
    const prepared: PreparedRequest = {
      method,
      url: buildUrl(baseUrl, path, options.query),
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      signal: options.signal,
    };
    const sentToken = session?.tokenStore.get() ?? null;
    // Read with the token: if the session ends (logout or expiry) while this request is in flight,
    // nothing this request gets back may revive it.
    const sentGeneration = session?.tokenStore.generation();
    try {
      return await send(prepared, sentToken);
    } catch (error: unknown) {
      const canRefresh =
        session !== undefined &&
        isUnauthenticated(error) &&
        options.signal?.aborted !== true &&
        options.skipSessionRefresh !== true &&
        session.isAuthRequest?.(path) !== true &&
        // An expired session stays expired until a new token is set: its refresh cookie is likely revoked.
        !session.tokenStore.isExpired();
      if (!canRefresh) {
        throw error;
      }
      const { tokenStore } = session;
      // The session this request was sent with ended meanwhile (logout or expiry). Even if a new
      // login started since, possibly of another user, the request is not replayed with it.
      const refreshGeneration = tokenStore.generation();
      if (refreshGeneration !== sentGeneration) {
        throw error;
      }
      // Another request of this session refreshed while this one was in flight: reuse that token.
      // Same generation, so it is a renewal of this identity, never a login (`start`).
      const currentToken = tokenStore.get();
      let newToken: string | null;
      if (currentToken !== null && currentToken !== sentToken) {
        newToken = currentToken;
      } else {
        const { result, startGeneration } = startRefresh(session, refreshGeneration);
        const outcome = await result;
        // Fail closed: logout or expiry during the refresh (both change the generation) always wins
        // over its late result, and so does a refresh that started in a session that had already
        // ended when this request joined it. It is dropped and nobody is notified again.
        const generation = tokenStore.generation();
        if (startGeneration !== generation || sentGeneration !== generation || tokenStore.isExpired()) {
          throw error;
        }
        if (outcome.kind === 'unavailable') {
          throw outcome.error;
        }
        newToken = outcome.token;
        // A token set meanwhile in this same generation (another refresh of this session; a login
        // calls `start`, which changes the generation) always wins, whether the refresh returned a
        // token or failed: it is kept and used for the retry, never overwritten, and a failed
        // refresh does not expire it.
        const latestToken = tokenStore.get();
        if (latestToken !== null && latestToken !== sentToken) {
          newToken = latestToken;
        } else if (newToken === null) {
          expire(session);
          throw error;
        } else {
          tokenStore.set(newToken);
        }
      }
      const retryGeneration = tokenStore.generation();
      options.signal?.throwIfAborted();
      try {
        return await send(prepared, newToken);
      } catch (retryError: unknown) {
        if (!isUnauthenticated(retryError)) {
          throw retryError;
        }
        // No second refresh: a token that was just issued and is still rejected means no session.
        // Unless the session already ended (and maybe a new login began) during the retry.
        if (tokenStore.generation() === retryGeneration) {
          expire(session);
        }
        throw error;
      }
    }
  }

  return {
    get: (path, options) => request('GET', path, options),
    post: (path, options) => request('POST', path, options),
    put: (path, options) => request('PUT', path, options),
    patch: (path, options) => request('PATCH', path, options),
    delete: (path, options) => request('DELETE', path, options),
  };
}
