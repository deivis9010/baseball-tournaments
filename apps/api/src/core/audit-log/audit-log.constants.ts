/*
 * Limits of an audit log entry, shared by the service (first check) and the schema (second line),
 * so neither layer imports the other.
 */

/**
 * A field name or an entity type: letters, digits, `_` and `.`, 1 to 64 characters. Short enough
 * and narrow enough that a value (an email, a password, a sentence) cannot be stored in its place.
 */
export const AUDIT_IDENTIFIER_PATTERN = /^[A-Za-z0-9_.]{1,64}$/;

/** Most field names one entry may list in `changedFields`. */
export const AUDIT_CHANGED_FIELDS_MAX = 50;

/** Longest `reason` (it is a code, not a sentence). */
export const AUDIT_REASON_MAX_LENGTH = 64;

/**
 * A reason is a code written by our code (`adminRequest`, `seed`, `passwordResetByAdmin`): it starts
 * with a lowercase letter and has no spaces or `@`, so free text, emails or names cannot go there.
 */
export const AUDIT_REASON_PATTERN = /^[a-z][A-Za-z0-9_.]{0,63}$/;
