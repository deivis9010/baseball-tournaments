import { createContext } from 'react';

import type { SessionController } from './session-controller';

/** The session controller of the app, provided by `SessionProvider`. Read it with `useSession`. */
export const SessionContext = createContext<SessionController | null>(null);
