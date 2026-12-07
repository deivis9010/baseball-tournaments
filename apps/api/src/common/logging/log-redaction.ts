/**
 * Log paths whose value is replaced by `LOG_CENSOR`. Secrets must never reach the logs
 * (docs/standards/security-owasp.md, A09). Extend this list when a new secret appears.
 * The cookie headers carry the refresh token; `*.x` matches the field one level deep (`body.newPassword`).
 */
export const LOG_REDACT_PATHS: readonly string[] = [
  'req.headers.authorization',
  'req.headers.cookie',
  'res.headers["set-cookie"]',
  '*.password',
  '*.currentPassword',
  '*.newPassword',
  '*.passwordHash',
  '*.token',
  '*.tokenHash',
  '*.accessToken',
  '*.refreshToken',
];

export const LOG_CENSOR = '[REDACTED]';
