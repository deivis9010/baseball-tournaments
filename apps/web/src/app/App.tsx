import { RouterProvider } from 'react-router/dom';

import { SessionProvider } from '../core/session/SessionProvider';
import { ErrorTextProvider } from '../core/ui/ErrorTextProvider';
import { baseballErrorText } from './error-texts';
import { router } from './router';
import { sessionController } from './session';

/**
 * App shell: the session around the router with every page, and the texts of the domain error codes.
 * Providers that need no route or session (i18n) wrap it in `main.tsx`.
 */
export function App() {
  return (
    <ErrorTextProvider resolve={baseballErrorText}>
      <SessionProvider controller={sessionController}>
        <RouterProvider router={router} />
      </SessionProvider>
    </ErrorTextProvider>
  );
}
