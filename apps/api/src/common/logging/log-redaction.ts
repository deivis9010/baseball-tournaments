import { EDGE_CLIENT_IP_HEADER, EDGE_PROXY_SECRET_HEADER } from '../security/edge-proxy-headers';

/**
 * Log paths whose value is replaced by `LOG_CENSOR`. Secrets must never reach the logs
 * (docs/standards/security-owasp.md, A09). Extend this list when a new secret appears.
 * The cookie headers carry the refresh token; `*.x` matches the field one level deep (`body.newPassword`).
 * The edge proxy headers carry its shared secret and the client IP (personal data).
 * The CURP is personal data in clear, encrypted or as its fingerprint (ADR 0014); `body.curp` and
 * `*.newPlayer.curp` cover a request body and the nested new player of a roster entry. The field
 * encryption variables are listed in case the configuration is ever logged.
 */
export const LOG_REDACT_PATHS: readonly string[] = [
  'req.headers.authorization',
  'req.headers.cookie',
  'res.headers["set-cookie"]',
  `req.headers["${EDGE_PROXY_SECRET_HEADER}"]`,
  `req.headers["${EDGE_CLIENT_IP_HEADER}"]`,
  '*.password',
  '*.currentPassword',
  '*.newPassword',
  '*.passwordHash',
  '*.token',
  '*.tokenHash',
  '*.accessToken',
  '*.refreshToken',
  'body.curp',
  '*.curp',
  '*.curpEncrypted',
  '*.curpHash',
  '*.newPlayer.curp',
  'FIELD_ENCRYPTION_KEYS',
  'FIELD_FINGERPRINT_KEY',
  '*.FIELD_ENCRYPTION_KEYS',
  '*.FIELD_FINGERPRINT_KEY',
];

export const LOG_CENSOR = '[REDACTED]';
