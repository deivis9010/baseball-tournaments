/** Runs tasks one at a time under one lock name, across every tab of the origin when the browser allows it. */
export interface CrossTabLock {
  /** Runs `task` once the lock is held and releases it when the task settles. Resolves or rejects like `task`. */
  run<T>(task: () => Promise<T>): Promise<T>;
}

/** The part of the Web Locks API (`navigator.locks`) the lock uses; a test passes a fake. */
export interface LockRequester {
  request<T>(name: string, callback: () => Promise<T>): Promise<T>;
}

/** `navigator.locks` when the browser has it (secure contexts only; not in jsdom), otherwise `undefined`. */
function browserLocks(): LockRequester | undefined {
  const navigatorRef = globalThis.navigator as Partial<Navigator> | undefined;
  const locks = navigatorRef?.locks;
  if (locks === undefined) {
    return undefined;
  }
  return { request: (name, callback) => locks.request(name, () => callback()) };
}

/**
 * Creates a lock named `name`. With the Web Locks API, every tab of the origin that asks for the same
 * name waits for the holder, so two tabs never refresh the session at the same time: they share the
 * refresh cookie, and a second refresh that replays an already rotated token after the API grace
 * period revokes the whole session.
 *
 * Without the Web Locks API (an old browser or a non-secure context) it falls back to an in-tab queue:
 * tasks of this tab still run one at a time, but tabs are not serialized with each other, so the
 * cross-tab protection is then best-effort.
 */
export function createCrossTabLock(name: string, locks: LockRequester | undefined = browserLocks()): CrossTabLock {
  if (locks !== undefined) {
    return { run: (task) => locks.request(name, task) };
  }
  let tail: Promise<unknown> = Promise.resolve();
  return {
    run: (task) => {
      const result = tail.then(task);
      // The next task waits for this one whether it resolves or rejects.
      tail = result.catch(() => undefined);
      return result;
    },
  };
}
