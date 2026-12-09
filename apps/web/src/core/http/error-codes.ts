import { ERROR_CODES, type ErrorCode } from '@baseball-tournaments/contracts/core';

/** Client-only codes (ADR 0007): the web creates them itself and the API never sends them. */
export const CLIENT_ERROR_CODES = {
  /** The request failed before any response arrived (offline, DNS, CORS, aborted connection). */
  NETWORK_ERROR: 'NETWORK_ERROR',
  /** A response arrived but its body is not a `{ code }` JSON, for example an HTML page from a proxy. */
  UNEXPECTED_RESPONSE: 'UNEXPECTED_RESPONSE',
  /**
   * Signed out on this device, but the API did not confirm the logout (no response, `403`, `5xx`...).
   * The logout is retried on the next boot of the tab, before any session restore.
   */
  LOGOUT_UNCONFIRMED: 'LOGOUT_UNCONFIRMED',
} as const;

export type ClientErrorCode = (typeof CLIENT_ERROR_CODES)[keyof typeof CLIENT_ERROR_CODES];

/** Fails typecheck when a client-only code reuses a code of the contracts (the meaning would clash). */
type AssertNever<T extends never> = T;
export type ClientCodesDoNotOverlapContractCodes = AssertNever<Extract<ClientErrorCode, ErrorCode>>;

/**
 * Generic error codes the web knows how to translate: the API codes from the contracts package plus
 * the client-only codes. Each one needs an `errors.<CODE>` text in every core locale (typecheck and a
 * test enforce it). Domain codes are added by their features.
 */
export const WEB_ERROR_CODES = {
  ...ERROR_CODES,
  ...CLIENT_ERROR_CODES,
} as const;

export type WebErrorCode = (typeof WEB_ERROR_CODES)[keyof typeof WEB_ERROR_CODES];

const KNOWN_CODES: readonly string[] = Object.values(WEB_ERROR_CODES);

/** Narrows a code received from the API to one the web can translate. */
export function isKnownErrorCode(code: unknown): code is WebErrorCode {
  return typeof code === 'string' && KNOWN_CODES.includes(code);
}
