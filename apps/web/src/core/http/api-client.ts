import { env } from '../config/env';
import { accessTokenStore } from '../session/access-token-store';
import { createRefreshCoordinator } from '../session/refresh-coordinator';
import { sessionConfig } from '../session/session-config';
import { createHttpClient } from './http-client';

const refreshCoordinator = createRefreshCoordinator(sessionConfig.refreshSession);

/** The client the app uses for every API call, with the in-memory session and single-flight refresh. */
export const apiClient = createHttpClient({
  baseUrl: env.apiBaseUrl,
  session: {
    tokenStore: accessTokenStore,
    refreshSession: (generation) => refreshCoordinator.refresh(generation),
    onSessionExpired: sessionConfig.onSessionExpired,
    isRefreshRequest: sessionConfig.isRefreshRequest,
  },
});
