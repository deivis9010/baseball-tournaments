import { ERROR_CODES } from '@baseball-tournaments/contracts/core';

declare const domainErrorCodeBrand: unique symbol;

/**
 * An error code declared by a domain module through `defineErrorCodes`. The brand means a plain
 * string literal does not type-check as a code, so a typo cannot reach a response; only the core
 * `ERROR_CODES` and the values returned by `defineErrorCodes` can.
 */
export type DomainErrorCode = string & { readonly [domainErrorCodeBrand]: true };

/** UPPER_SNAKE_CASE: an uppercase letter first, single underscores between words, at most 64 characters. */
const ERROR_CODE_PATTERN = /^(?=.{1,64}$)[A-Z][A-Z0-9]*(_[A-Z0-9]+)*$/;

const CORE_ERROR_CODES: ReadonlySet<string> = new Set(Object.values(ERROR_CODES));

/**
 * Declares the error codes of a domain module, for example
 * `defineErrorCodes({ TEAM_NOT_FOUND: 'TEAM_NOT_FOUND' })`. It checks each code at startup (module
 * load) and returns a frozen copy typed as `DomainErrorCode`s, which `AppError` accepts.
 *
 * @throws Error when a code is not UPPER_SNAKE_CASE, is already a core code or appears twice in `codes`.
 */
export function defineErrorCodes<const T extends Record<string, string>>(
  codes: T,
): { readonly [K in keyof T]: DomainErrorCode } {
  const seen = new Set<string>();
  for (const code of Object.values(codes)) {
    if (!ERROR_CODE_PATTERN.test(code)) throw new Error(`Malformed error code: ${code}`);
    if (CORE_ERROR_CODES.has(code)) throw new Error(`Error code is already a core code: ${code}`);
    if (seen.has(code)) throw new Error(`Error code is declared twice: ${code}`);
    seen.add(code);
  }
  // The checks above are what makes these strings codes; the brand only exists at compile time.
  return Object.freeze({ ...codes }) as unknown as { readonly [K in keyof T]: DomainErrorCode };
}
