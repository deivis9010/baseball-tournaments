import { useEffect } from 'react';
import type { ReactNode } from 'react';

import { SessionContext } from './session-context';
import type { SessionController } from './session-controller';

export interface SessionProviderProps {
  /** Composed by the app (see `app/session.ts`), so core does not know the API client. */
  controller: SessionController;
  children: ReactNode;
}

/**
 * Provides the session to the app. On mount it opens the cross-tab channel and restores the session
 * once (silent refresh, then `GET /api/me`). While the API is unreachable, it tries again when the
 * browser says the connection is back.
 */
export function SessionProvider({ controller, children }: SessionProviderProps) {
  useEffect(() => {
    controller.start();
    return () => {
      controller.stop();
    };
  }, [controller]);

  useEffect(() => {
    function retryWhenOnline() {
      if (controller.getState().status === 'unavailable') {
        void controller.restore();
      }
    }
    window.addEventListener('online', retryWhenOnline);
    return () => {
      window.removeEventListener('online', retryWhenOnline);
    };
  }, [controller]);

  return <SessionContext value={controller}>{children}</SessionContext>;
}
