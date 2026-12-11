/*
 * Headers the edge proxy (Cloudflare Pages Function in front of the API) adds to every request it
 * forwards. Both are redacted from the logs (`LOG_REDACT_PATHS`): one is a secret, the other
 * personal data.
 */

/** The shared secret (`EDGE_PROXY_SECRET`), proof that the request came through the edge proxy. */
export const EDGE_PROXY_SECRET_HEADER = 'x-edge-proxy-secret';

/** The client IP the edge proxy saw (copied from `CF-Connecting-IP`). */
export const EDGE_CLIENT_IP_HEADER = 'x-edge-client-ip';
