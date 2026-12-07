/**
 * The stored form of an email: trimmed and lowercase. The schema applies the same transformation on
 * write; queries normalize with this function so `' Ana@Example.test '` finds `ana@example.test`.
 */
export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}
