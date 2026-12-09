import { use, useSyncExternalStore } from 'react';

import { SessionContext } from './session-context';
import type { SessionController, SessionState } from './session-controller';

export interface UseSessionResult {
  readonly state: SessionState;
  readonly signIn: SessionController['signIn'];
  readonly signOut: SessionController['signOut'];
  readonly restore: SessionController['restore'];
  readonly changePassword: SessionController['changePassword'];
  readonly resetPassword: SessionController['resetPassword'];
}

/** Returns the session state and its actions. Must be used inside `SessionProvider`. */
export function useSession(): UseSessionResult {
  const controller = use(SessionContext);
  if (!controller) {
    throw new Error('useSession must be used inside a SessionProvider.');
  }
  const state = useSyncExternalStore(controller.subscribe, controller.getState);
  return {
    state,
    signIn: controller.signIn,
    signOut: controller.signOut,
    restore: controller.restore,
    changePassword: controller.changePassword,
    resetPassword: controller.resetPassword,
  };
}
