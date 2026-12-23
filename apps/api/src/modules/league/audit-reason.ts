/**
 * An error code as the `reason` of an audit entry, which must be a short lower camel case identifier
 * (`AUDIT_REASON_PATTERN`): `ROSTER_NUMBER_TAKEN` → `rosterNumberTaken`.
 */
export function auditReasonOf(code: string): string {
  return code
    .toLowerCase()
    .split('_')
    .map((word, index) => (index === 0 ? word : `${word.charAt(0).toUpperCase()}${word.slice(1)}`))
    .join('');
}
