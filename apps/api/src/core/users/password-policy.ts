import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH, textLength } from '@baseball-tournaments/contracts/core';
import { normalizeEmail } from './normalize-email';

/** Constraint keys of a rejected password, reported in `details.fields[].constraints`. */
export const PASSWORD_CONSTRAINTS = {
  /** Same key as `@MinTextLength`, so the web translates one key for both. */
  MIN_LENGTH: 'minLength',
  MAX_LENGTH: 'maxLength',
  DIFFERS_FROM_EMAIL: 'differsFromEmail',
  /** A password change that keeps the same password (checked by the change, which knows the current one). */
  DIFFERS_FROM_CURRENT: 'differsFromCurrent',
} as const;

export type PasswordConstraint = (typeof PASSWORD_CONSTRAINTS)[keyof typeof PASSWORD_CONSTRAINTS];

/**
 * The rules a new password breaks, empty when it is acceptable. NIST SP 800-63B: length limits only,
 * no composition rules, and it must not be the account's own email (compared case-insensitively).
 *
 * Length counts Unicode code points with `textLength`, as `@MinTextLength`/`@MaxTextLength` do, so
 * the DTO and this check never disagree.
 */
export function passwordPolicyViolations(password: string, email: string): PasswordConstraint[] {
  const length = textLength(password);
  const violations: PasswordConstraint[] = [];
  if (length < PASSWORD_MIN_LENGTH) violations.push(PASSWORD_CONSTRAINTS.MIN_LENGTH);
  if (length > PASSWORD_MAX_LENGTH) violations.push(PASSWORD_CONSTRAINTS.MAX_LENGTH);
  if (normalizeEmail(password) === normalizeEmail(email)) violations.push(PASSWORD_CONSTRAINTS.DIFFERS_FROM_EMAIL);
  return violations;
}
