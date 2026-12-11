import { COMMON_ERROR_CODES, type ErrorCode, type ErrorResponse } from '@baseball-tournaments/contracts/core';

/**
 * Edge proxy of `/api/*` to the API origin, run as a Cloudflare Pages Function. The web keeps calling
 * a relative `/api`, so the refresh cookie stays first-party and CORS is not involved, as with the
 * Vite proxy in development. It lives outside `functions/` so Pages does not route this file.
 *
 * Runtime: Workers (fetch, Request, Response, URL). No Node APIs.
 */

/**
 * Bindings read by the proxy. Typed as `unknown` because they come from the Pages project settings,
 * not from code: they are validated on every request and the proxy fails closed when they are wrong.
 */
export interface ApiProxyEnv {
  /** Origin of the API, for example `https://api.example.com`. https only, no path, query or credentials. */
  readonly API_ORIGIN?: unknown;
  /** Shared secret the API checks before trusting `x-edge-client-ip`. At least 32 characters. */
  readonly EDGE_PROXY_SECRET?: unknown;
}

/** Sends the upstream request. Injected so tests run without network. */
export type ProxyFetch = (request: Request) => Promise<Response>;

export const EDGE_CLIENT_IP_HEADER = 'x-edge-client-ip';
export const EDGE_PROXY_SECRET_HEADER = 'x-edge-proxy-secret';
export const MIN_PROXY_SECRET_LENGTH = 32;

const API_PATH = '/api';

/** Set by Cloudflare at the edge from the TCP connection; a client cannot forge it. */
const CONNECTING_IP_HEADER = 'cf-connecting-ip';

/** Hop-by-hop headers (RFC 9110 section 7.6.1) apply to one connection and are never forwarded. */
const HOP_BY_HOP_HEADERS = new Set([
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'proxy-connection',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
]);

/**
 * Client address headers a client could forge, and the edge's own headers. The API learns the client
 * address only from `x-edge-client-ip`, which this proxy sets with the secret.
 */
const CLIENT_ADDRESS_HEADERS = new Set(['host', 'forwarded', 'x-real-ip', 'true-client-ip']);
const STRIPPED_HEADER_PREFIXES = ['x-edge-', 'x-forwarded-', 'cf-', 'proxy-'];

/** `fetch` needs `duplex: 'half'` to stream a request body (Node and the spec); TS lib types lack it. */
interface StreamingRequestInit extends RequestInit {
  duplex?: 'half';
}

interface ProxyConfig {
  readonly apiOrigin: string;
  readonly secret: string;
}

function jsonError(status: number, code: ErrorCode): Response {
  const body: ErrorResponse = { code };
  return new Response(JSON.stringify(body), {
    status,
    // These responses come from the edge, so neither helmet nor `_headers` adds nosniff to them.
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' },
  });
}

function parseApiOrigin(value: unknown): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return undefined;
  }
  const valid =
    url.protocol === 'https:' &&
    url.username === '' &&
    url.password === '' &&
    url.pathname === '/' &&
    url.search === '' &&
    url.hash === '' &&
    // `?` or `#` with nothing after them parse to an empty search or hash; reject them too.
    !/[?#]/.test(value);
  return valid ? url.origin : undefined;
}

function readConfig(env: ApiProxyEnv): ProxyConfig | undefined {
  const apiOrigin = parseApiOrigin(env.API_ORIGIN);
  const secret = env.EDGE_PROXY_SECRET;
  if (apiOrigin === undefined || typeof secret !== 'string' || secret.length < MIN_PROXY_SECRET_LENGTH) {
    return undefined;
  }
  return { apiOrigin, secret };
}

/**
 * Upstream URL with the same path and query, or `undefined` when it would leave the API origin or the
 * `/api` path. The incoming pathname is already normalized by the URL parser (dot segments, including
 * `%2e%2e`, are resolved and backslashes read as `/`), so a `//host` path is the remaining way to
 * change the origin; the checks hold for any input anyway.
 */
function buildTarget(requestUrl: string, apiOrigin: string): URL | undefined {
  const incoming = new URL(requestUrl);
  let target: URL;
  try {
    target = new URL(incoming.pathname + incoming.search, apiOrigin);
  } catch {
    return undefined;
  }
  const inApiPath = target.pathname === API_PATH || target.pathname.startsWith(`${API_PATH}/`);
  return target.origin === apiOrigin && inApiPath ? target : undefined;
}

const IPV4 = /^(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(?:\.(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/;
const IPV6_GROUP = /^[\da-f]{1,4}$/i;

function isIpv4(value: string): boolean {
  return IPV4.test(value);
}

/**
 * Textual IPv6 (RFC 4291 section 2.2): eight groups, at most one `::`, optionally ending with a dotted
 * IPv4 that counts as two groups. Zone ids (`%eth0`) are rejected: they are never a client address.
 */
function isIpv6(value: string): boolean {
  if (value.length > 45 || !value.includes(':')) {
    return false;
  }
  const halves = value.split('::');
  if (halves.length > 2) {
    return false;
  }
  const groupsOf = (part: string): string[] => (part === '' ? [] : part.split(':'));
  const head = groupsOf(halves[0] ?? '');
  const tail = groupsOf(halves[1] ?? '');
  const groups = [...head, ...tail];
  let count = groups.length;
  const last = groups.at(-1);
  if (last?.includes('.') === true) {
    if (!isIpv4(last)) {
      return false;
    }
    groups.pop();
    count += 1;
  }
  if (!groups.every((group) => IPV6_GROUP.test(group))) {
    return false;
  }
  return halves.length === 2 ? count < 8 : count === 8;
}

/** Whether a value is a plain IPv4 or IPv6 address. `node:net` is not available in Workers. */
export function isIpAddress(value: string): boolean {
  return isIpv4(value) || isIpv6(value);
}

function isStrippedHeader(name: string, connectionTokens: ReadonlySet<string>): boolean {
  return (
    HOP_BY_HOP_HEADERS.has(name) ||
    connectionTokens.has(name) ||
    CLIENT_ADDRESS_HEADERS.has(name) ||
    STRIPPED_HEADER_PREFIXES.some((prefix) => name.startsWith(prefix))
  );
}

/**
 * Copies the client headers that the API needs (Origin, Cookie, X-Requested-With, Content-Type,
 * Authorization...) and drops connection-level, forged-address and edge headers. Then sets the client
 * address, only when Cloudflare gave a valid one, and the secret that makes the API trust it.
 */
function buildUpstreamHeaders(incoming: Headers, secret: string): Headers {
  const connectionTokens = new Set(
    (incoming.get('connection') ?? '')
      .split(',')
      .map((token) => token.trim().toLowerCase())
      .filter((token) => token !== ''),
  );
  const headers = new Headers();
  incoming.forEach((value, name) => {
    if (!isStrippedHeader(name, connectionTokens)) {
      headers.append(name, value);
    }
  });
  const clientIp = incoming.get(CONNECTING_IP_HEADER)?.trim();
  if (clientIp !== undefined && isIpAddress(clientIp)) {
    headers.set(EDGE_CLIENT_IP_HEADER, clientIp);
  }
  headers.set(EDGE_PROXY_SECRET_HEADER, secret);
  return headers;
}

/**
 * Proxies one `/api/*` request to the API. Answers `503 SERVICE_UNAVAILABLE` when the bindings are
 * missing or invalid, `404 ROUTE_NOT_FOUND` when the path would leave `/api` on the API origin, and
 * `502 SERVICE_UNAVAILABLE` when the API cannot be reached; none of them carries error details. The
 * upstream response (status, headers including every `Set-Cookie`, body) is returned as is, and
 * redirects are passed through, not followed. No own timeout: the web client has one, and a cold
 * start of the API can take longer than any fixed value here.
 */
export async function proxyToApi(request: Request, env: ApiProxyEnv, fetchFn: ProxyFetch): Promise<Response> {
  const config = readConfig(env);
  if (config === undefined) {
    return jsonError(503, COMMON_ERROR_CODES.SERVICE_UNAVAILABLE);
  }
  const target = buildTarget(request.url, config.apiOrigin);
  if (target === undefined) {
    return jsonError(404, COMMON_ERROR_CODES.ROUTE_NOT_FOUND);
  }

  const hasBody = request.method !== 'GET' && request.method !== 'HEAD' && request.body !== null;
  const init: StreamingRequestInit = {
    method: request.method,
    headers: buildUpstreamHeaders(request.headers, config.secret),
    redirect: 'manual',
    ...(hasBody ? { body: request.body, duplex: 'half' } : {}),
  };

  let upstream: Response;
  try {
    upstream = await fetchFn(new Request(target, init));
  } catch {
    // The error text may name hosts or internals, so it is not forwarded.
    return jsonError(502, COMMON_ERROR_CODES.SERVICE_UNAVAILABLE);
  }
  // A new Response keeps status, statusText and every header (several `Set-Cookie` included) and is
  // mutable, unlike the one fetch returns.
  return new Response(upstream.body, upstream);
}
