import { createAuthApi } from '../core/auth/auth-api';
import { env } from '../core/config/env';
import { createApiClient } from '../core/http/api-client';
import { createSessionConfig } from '../core/session/session-config';

/**
 * Hook called once when the session is lost. For now it only leaves the app signed out (the HTTP
 * client already cleared the token).
 */
function handleSessionExpired(): void {
  // TODO(H6): Task 13 clears the user state of the session provider and navigates to sign in.
}

/** Session endpoints (login, refresh, logout, password reset), on a client without a session. */
export const authApi = createAuthApi({ baseUrl: env.apiBaseUrl });

/** The client every API call of the app goes through. */
export const apiClient = createApiClient({
  sessionConfig: createSessionConfig({ onExpired: handleSessionExpired, authApi }),
});
