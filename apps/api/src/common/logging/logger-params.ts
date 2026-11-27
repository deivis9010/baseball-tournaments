import type { ServerResponse } from 'node:http';
import type { Params } from 'nestjs-pino';
import type { LevelWithSilent } from 'pino';
import type { AppConfigService } from '../../core/config/app-config.service';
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
 * Keeps only id, method, path, headers (redacted) and remote address. The query string is dropped
 * (from `url` and the `query`/`params` fields), because it can carry tokens or personal data.
 * The raw incoming `x-request-id` header is dropped too: the final (validated) id is already `id`,
 * and the raw value is client input. Bodies are never logged.
 */
export function serializeRequest(req: SerializedRequestInput): LoggedRequest {
  return {
    id: req.id,
    method: req.method,
    url: typeof req.url === 'string' ? withoutQuery(req.url) : req.url,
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

/** 5xx or a failed response → error; 4xx (the client must change the request) → warn; else info. */
export function levelForResponse(
  _req: unknown,
  res: Pick<ServerResponse, 'statusCode'>,
  error?: Error,
): LevelWithSilent {
  if (error !== undefined || res.statusCode >= 500) return 'error';
  if (res.statusCode >= 400) return 'warn';
  return 'info';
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
      redact: { paths: [...LOG_REDACT_PATHS], censor: LOG_CENSOR },
      serializers: { req: serializeRequest },
      // TODO(H2-T7): skip the automatic request logs of /api/health with `autoLogging.ignore`.
      ...(config.nodeEnv === 'development'
        ? { transport: { target: 'pino-pretty', options: { singleLine: true } } }
        : {}),
    },
  };
}
