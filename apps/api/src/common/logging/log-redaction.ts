/**
 * Log paths whose value is replaced by `LOG_CENSOR`. Secrets must never reach the logs
 * (docs/standards/security-owasp.md, A09). Extend this list when a new secret appears (H6: auth).
 */
export const LOG_REDACT_PATHS: readonly string[] = [
  'req.headers.authorization',
  'req.headers.cookie',
  'res.headers["set-cookie"]',
  '*.password',
  '*.token',
];

export const LOG_CENSOR = '[REDACTED]';
