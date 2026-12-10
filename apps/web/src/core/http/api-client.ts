import { env } from '../config/env';
import { type AccessTokenStore, accessTokenStore } from '../session/access-token-store';
import { createRefreshCoordinator } from '../session/refresh-coordinator';
import type { SessionConfig } from '../session/session-config';
import { createHttpClient, type HttpClient } from './http-client';

export interface ApiClientOptions {
  /** Built by the app with `createSessionConfig`, which receives the app's expiry hook. */
  readonly sessionConfig: SessionConfig;
  /** Defaults to the app's in-memory store. */
  readonly tokenStore?: AccessTokenStore;
  /** Defaults to the validated `env.apiBaseUrl`. */
  readonly baseUrl?: string;
  readonly fetchFn?: typeof fetch;
}

/**
 * Creates the client the app uses for every API call, with the in-memory session and a single-flight
 * refresh. The app composes it once (see `app/session.ts`), because only the app knows what to do
 * when the session expires.
 */
export function createApiClient({
  sessionConfig,
  tokenStore = accessTokenStore,
  baseUrl = env.apiBaseUrl,
  fetchFn,
}: ApiClientOptions): HttpClient {
  // Never with `acceptIdentityChange`: a refresh of a request always checks the identity.
  const refreshCoordinator = createRefreshCoordinator(() => sessionConfig.refreshSession());
  return createHttpClient({
    baseUrl,
    fetchFn,
    session: {
      tokenStore,
      refreshSession: (generation) => refreshCoordinator.refresh(generation),
      onSessionExpired: sessionConfig.onSessionExpired,
      isAuthRequest: sessionConfig.isAuthRequest,
    },
  });
}
