import { randomUUID } from 'node:crypto';
import type { IncomingHttpHeaders, IncomingMessage } from 'node:http';

/** The part of `ServerResponse` that `genReqId` uses. */
export interface HeaderSetter {
  setHeader(name: string, value: string): unknown;
}

/** Header that carries the request id, in the request (optional) and in every response. */
export const REQUEST_ID_HEADER = 'x-request-id';

/**
 * An incoming id is trusted only when it is short and made of letters, digits and dashes, so a
 * client cannot inject new lines, markup or huge values into the logs through this header.
 */
const SAFE_REQUEST_ID = /^[A-Za-z0-9-]{1,64}$/;

/** True when `value` has the shape of a request id this app trusts (see `SAFE_REQUEST_ID`). */
export function isSafeRequestId(value: string): boolean {
  return SAFE_REQUEST_ID.test(value);
}

/** Keeps a safe incoming `x-request-id` (the first one when repeated); otherwise a new UUID. */
export function resolveRequestId(headers: IncomingHttpHeaders): string {
  const value = headers[REQUEST_ID_HEADER];
  const candidate = Array.isArray(value) ? value[0] : value;
  return candidate !== undefined && isSafeRequestId(candidate) ? candidate : randomUUID();
}

/**
 * `genReqId` of pino-http: runs once per request, before any route, and echoes the final id in the
 * response, so it is present on every response that goes through the logger middleware.
 */
export function genReqId(req: Pick<IncomingMessage, 'headers'>, res: HeaderSetter): string {
  const id = resolveRequestId(req.headers);
  res.setHeader(REQUEST_ID_HEADER, id);
  return id;
}
