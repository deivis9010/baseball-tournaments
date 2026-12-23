import type { ServerResponse } from 'node:http';
import type { Params } from 'nestjs-pino';
import type { LevelWithSilent } from 'pino';
import { GLOBAL_PREFIX } from '../../core/bootstrap/configure-app';
import type { AppConfigService } from '../../core/config/app-config.service';
import { HEALTH_ROUTE } from '../../core/health/health.constants';
import { serializeError } from './error-serializer';
import { LOG_CENSOR, LOG_REDACT_PATHS } from './log-redaction';
import { genReqId, REQUEST_ID_HEADER } from './request-id';

/** The request as pino-http hands it to a `req` serializer (already reduced by the default one). */
export interface SerializedRequestInput {
  readonly id?: unknown;
  readonly method?: unknown;
  readonly url?: unknown;
  readonly headers?: unknown;
  readonly remoteAddress?: unknown;
}

export interface LoggedRequest {
  readonly id: unknown;
  readonly method: unknown;
  readonly url: unknown;
  readonly headers: unknown;
  readonly remoteAddress: unknown;
}

/**
 * Keeps only id, method, path, headers (redacted) and remote address. The logged path never holds what a
 * client typed in it: every segment of an unknown shape is masked (see `safePathOf`), and the query
 * string is dropped (from `url` and the `query`/`params` fields), because it can carry tokens or personal
 * data. The raw incoming `x-request-id` header is dropped too: the final (validated) id is already `id`,
 * and the raw value is client input. Bodies are never logged.
 *
 * pino-http serializes the request once, when it arrives (it binds `req` to the request's child logger),
 * before Express has matched the route, so the template cannot be used here. The response line adds it
 * as `route` (see `routeProps`).
 */
export function serializeRequest(req: SerializedRequestInput): LoggedRequest {
  return {
    id: req.id,
    method: req.method,
    url: typeof req.url === 'string' ? safePathOf(req.url) : req.url,
    headers: withoutRequestIdHeader(req.headers),
    remoteAddress: req.remoteAddress,
  };
}

function withoutRequestIdHeader(headers: unknown): unknown {
  if (typeof headers !== 'object' || headers === null) return headers;
  return Object.fromEntries(Object.entries(headers).filter(([name]) => name !== REQUEST_ID_HEADER));
}

/** The path of a URL, without its query string (which can carry tokens or personal data). */
export function withoutQuery(url: string): string {
  const queryStart = url.indexOf('?');
  return queryStart === -1 ? url : url.slice(0, queryStart);
}

/** Replaces, in a logged path, each segment that may hold what a client typed. */
export const MASKED_PATH_SEGMENT = ':masked';

/**
 * Path segments kept in the logs: a MongoDB ObjectId (24 lowercase hex characters, an opaque id) or a
 * route literal (lowercase words of letters joined by single hyphens: `organizations`, `search-by-curp`).
 * Anything else is masked: digits (a CURP always has six, as do phones and dates), uppercase letters,
 * `@`, `.`, `%`-encoded characters, `_`... A name written in lowercase letters would pass, but no screen
 * puts a name in a path; the identifiers that are personal data have digits or uppercase letters.
 */
const SAFE_PATH_SEGMENT = /^(?:[0-9a-f]{24}|[a-z]{1,40}(?:-[a-z]{1,40}){0,5})$/;

/**
 * A path safe to log: no query string and every segment that is not `SAFE_PATH_SEGMENT` replaced with
 * `MASKED_PATH_SEGMENT` (`/api/players/XXXX9.../identity` → `/api/players/:masked/identity`). It also
 * covers a 404, where no route template exists.
 */
export function safePathOf(url: string): string {
  return withoutQuery(url)
    .split('/')
    .map((segment) => (segment === '' || SAFE_PATH_SEGMENT.test(segment) ? segment : MASKED_PATH_SEGMENT))
    .join('/');
}

function isObject(value: unknown): value is object {
  return typeof value === 'object' && value !== null;
}

/**
 * The template of the route Express matched (`/api/organizations/:organizationId/players/:id`), written
 * by our code; `undefined` when the path is not a string, or is a wildcard: the logger middleware itself
 * is mounted as the route `/api{/*splat}`, which is all a request that matched no handler (a 404) has.
 */
export function routeTemplateOf(req: unknown): string | undefined {
  if (!isObject(req) || !('route' in req) || !isObject(req.route) || !('path' in req.route)) return undefined;
  const { path } = req.route;
  if (typeof path !== 'string' || /[*{}()]/.test(path)) return undefined;
  const baseUrl = 'baseUrl' in req && typeof req.baseUrl === 'string' ? req.baseUrl : '';
  return `${baseUrl}${path}`;
}

/**
 * `customProps` of pino-http: it runs when the request arrives (no handler matched yet: nothing is added)
 * and again for the response line, which then gets `route`, the matched template. A 404 has none.
 */
export function routeProps(req: unknown): { readonly route?: string } {
  const route = routeTemplateOf(req);
  return route === undefined ? {} : { route };
}

/** The part of the request `levelForResponse` reads (`originalUrl` is set by Express). */
export interface LevelRequest {
  readonly method?: unknown;
  readonly url?: unknown;
  readonly originalUrl?: unknown;
}

const HEALTH_PATH = `/${GLOBAL_PREFIX}/${HEALTH_ROUTE}`;

/**
 * 5xx or a failed response → error; 4xx (the client must change the request) → warn; else info.
 * A successful `GET` or `HEAD /api/health` → silent (no log line): platform probes poll it every few seconds
 * and would flood the logs. A failed one (503) is still logged.
 *
 * This is done here and not with `autoLogging.ignore`, because pino-http calls `ignore` when the
 * request arrives, before the status is known, so it would hide the failures too.
 */
export function levelForResponse(
  req: LevelRequest,
  res: Pick<ServerResponse, 'statusCode'>,
  error?: Error,
): LevelWithSilent {
  if (error !== undefined || res.statusCode >= 500) return 'error';
  if (res.statusCode >= 400) return 'warn';
  if (isHealthCheck(req)) return 'silent';
  return 'info';
}

function isHealthCheck(req: LevelRequest): boolean {
  const url = typeof req.originalUrl === 'string' ? req.originalUrl : req.url;
  if (!isProbeMethod(req.method) || typeof url !== 'string') return false;
  const path = withoutQuery(url);
  return path === HEALTH_PATH || path === `${HEALTH_PATH}/`;
}

/** Probes use GET, and some (load balancers, uptime monitors) use HEAD, which Express answers with the GET route. */
function isProbeMethod(method: unknown): boolean {
  return method === 'GET' || method === 'HEAD';
}

type LoggerConfig = Pick<AppConfigService, 'logLevel' | 'nodeEnv'>;

/**
 * Options of nestjs-pino. JSON lines everywhere except in development, where pino-pretty (a dev
 * dependency) is used. It is referenced by name only in that branch, so production never loads it.
 */
export function buildLoggerParams(config: LoggerConfig): Params {
  return {
    pinoHttp: {
      level: config.logLevel,
      genReqId,
      customLogLevel: levelForResponse,
      customProps: routeProps,
      redact: { paths: [...LOG_REDACT_PATHS], censor: LOG_CENSOR },
      serializers: { req: serializeRequest, err: serializeError },
      ...(config.nodeEnv === 'development'
        ? { transport: { target: 'pino-pretty', options: { singleLine: true } } }
        : {}),
    },
  };
}
