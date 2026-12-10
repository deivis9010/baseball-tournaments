/** Name of the `BroadcastChannel` that tells the other tabs of the origin about sign in and sign out. */
export const SESSION_CHANNEL_NAME = 'session-events';

/**
 * What a tab tells the others. No account data travels: a tab that hears `signedIn` asks the API
 * who is signed in now (the refresh cookie is shared), so a message can never set an identity.
 */
export type SessionEvent = 'signedIn' | 'signedOut';

const SESSION_EVENTS: readonly string[] = ['signedIn', 'signedOut'] satisfies readonly SessionEvent[];

/** Sends and receives session events between the tabs of the origin. */
export interface SessionChannel {
  /** Tells the other tabs (never this one). */
  post(event: SessionEvent): void;
  /** Listens to the events of the other tabs. Returns the function that stops listening. */
  subscribe(listener: (event: SessionEvent) => void): () => void;
  close(): void;
}

/** The part of `BroadcastChannel` the session channel uses; a test passes a fake. */
export interface BroadcastPort {
  postMessage(message: unknown): void;
  addEventListener(type: 'message', listener: (event: MessageEvent) => void): void;
  removeEventListener(type: 'message', listener: (event: MessageEvent) => void): void;
  close(): void;
}

export type BroadcastPortFactory = (name: string) => BroadcastPort;

/** Narrows a received message (same origin, but still untrusted data) to a session event. */
function readEvent(data: unknown): SessionEvent | undefined {
  if (typeof data !== 'object' || data === null) {
    return undefined;
  }
  const { type } = data as { type?: unknown };
  return typeof type === 'string' && SESSION_EVENTS.includes(type) ? (type as SessionEvent) : undefined;
}

/** `BroadcastChannel` when the browser has it, otherwise `undefined`. */
function browserPortFactory(): BroadcastPortFactory | undefined {
  if (typeof globalThis.BroadcastChannel !== 'function') {
    return undefined;
  }
  return (name) => new BroadcastChannel(name);
}

/**
 * Opens the session channel, or returns `undefined` when the browser has no `BroadcastChannel`. Then
 * the other tabs only learn about a change of account on their next refresh (see `isCurrentIdentity`
 * in `createSessionConfig`), which ends their session instead of switching it.
 */
export function createSessionChannel(
  name: string = SESSION_CHANNEL_NAME,
  factory: BroadcastPortFactory | undefined = browserPortFactory(),
): SessionChannel | undefined {
  if (factory === undefined) {
    return undefined;
  }
  const port = factory(name);
  return {
    post: (event) => {
      port.postMessage({ type: event });
    },
    subscribe: (listener) => {
      const handler = (message: MessageEvent) => {
        const event = readEvent(message.data);
        if (event !== undefined) {
          listener(event);
        }
      };
      port.addEventListener('message', handler);
      return () => {
        port.removeEventListener('message', handler);
      };
    },
    close: () => {
      port.close();
    },
  };
}
