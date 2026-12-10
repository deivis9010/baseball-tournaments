import { RouterProvider } from 'react-router/dom';

import { SessionProvider } from '../core/session/SessionProvider';
import { router } from './router';
import { sessionController } from './session';

/**
 * App shell: the session around the router with every page. Providers that need no route or
 * session (i18n) wrap it in `main.tsx`.
 */
export function App() {
  return (
    <SessionProvider controller={sessionController}>
      <RouterProvider router={router} />
    </SessionProvider>
  );
}
