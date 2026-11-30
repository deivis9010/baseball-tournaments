/** Route of the health check, under the global prefix (`/api/health`). */
export const HEALTH_ROUTE = 'health';

/**
 * How long the MongoDB ping may take before the API reports itself down. Well under the
 * driver's server selection timeout (5 s) and the usual probe timeouts of hosting platforms, so a
 * slow database answers 503 quickly instead of holding the probe.
 */
export const HEALTH_PING_TIMEOUT_MS = 1_500;

/**
 * Requests per minute and client allowed on the health check. Far above any platform probe
 * (one every few seconds), so probes never get 429, but still a ceiling: the route is public and
 * every request pings the database.
 */
export const HEALTH_RATE_LIMIT = { limit: 300, ttl: 60_000 } as const;
