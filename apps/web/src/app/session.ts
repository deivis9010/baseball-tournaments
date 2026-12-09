import { changePassword, fetchMe } from '../core/auth/account-api';
import { createAuthApi } from '../core/auth/auth-api';
import { env } from '../core/config/env';
import { createApiClient } from '../core/http/api-client';
import { createSessionConfig } from '../core/session/session-config';
import { createSessionController } from '../core/session/session-controller';

/** Session endpoints (login, refresh, logout, password reset), on a client without a session. */
export const authApi = createAuthApi({ baseUrl: env.apiBaseUrl });

// The hooks below reach `sessionController` lazily (it is declared after the client it needs): they
// only run once requests are made, long after this module has loaded.
const sessionConfig = createSessionConfig({
  // The session could not be renewed: the state turns anonymous (`expired`) and the route guard
  // sends the user to `/sign-in?next=…&expired=1`. No imperative navigation, so this module does
  // not import the router and the router does not import it.
  onExpired: () => {
    sessionController.handleExpired();
  },
  authApi,
  // Another tab may have signed in with another account on the shared cookie.
  isCurrentIdentity: (accessToken) => sessionController.isCurrentIdentity(accessToken),
});

/** The client every API call of the app goes through. */
export const apiClient = createApiClient({ sessionConfig });

/** The session state of the app, given to `SessionProvider` in `App.tsx`. */
export const sessionController = createSessionController({
  authApi,
  refreshSession: sessionConfig.refreshSession,
  loadMe: () => fetchMe(apiClient),
  changePassword: (body) => changePassword(apiClient, body),
  // The same lock as the refreshes: the change replaces the shared refresh cookie.
  runExclusive: (task) => sessionConfig.runExclusive(task),
});
