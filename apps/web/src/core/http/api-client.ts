import { env } from '../config/env';
import { createHttpClient } from './http-client';

// TODO(H3 Task 7): add the session handling (refresh on `UNAUTHENTICATED`).
/** The client the app uses for every API call. */
export const apiClient = createHttpClient({ baseUrl: env.apiBaseUrl });
