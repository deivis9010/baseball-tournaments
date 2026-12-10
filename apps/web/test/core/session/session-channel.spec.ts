import { describe, expect, it, vi } from 'vitest';

import {
  type BroadcastPort,
  createSessionChannel,
  SESSION_CHANNEL_NAME,
  type SessionEvent,
} from '../../../src/core/session/session-channel';

function fakePort(): BroadcastPort & { emit: (data: unknown) => void; posted: unknown[]; closed: () => boolean } {
  const handlers = new Set<(event: MessageEvent) => void>();
  const posted: unknown[] = [];
  let closed = false;
  return {
    posted,
    closed: () => closed,
    emit: (data) => {
      for (const handler of handlers) {
        handler(new MessageEvent('message', { data }));
      }
    },
    postMessage: (message) => {
      posted.push(message);
    },
    addEventListener: (_type, handler) => {
      handlers.add(handler);
    },
    removeEventListener: (_type, handler) => {
      handlers.delete(handler);
    },
    close: () => {
      closed = true;
    },
  };
}

describe('createSessionChannel', () => {
  it('returns undefined when the browser has no BroadcastChannel', () => {
    vi.stubGlobal('BroadcastChannel', undefined);

    const channel = createSessionChannel();

    vi.unstubAllGlobals();
    expect(channel).toBeUndefined();
  });

  it('opens the port with the named constant by default', () => {
    const factory = vi.fn(() => fakePort());

    createSessionChannel(undefined, factory);

    expect(factory).toHaveBeenCalledWith(SESSION_CHANNEL_NAME);
  });

  it('posts the event without any account data', () => {
    const port = fakePort();
    const channel = createSessionChannel('test', () => port);

    channel?.post('signedOut');

    expect(port.posted).toEqual([{ type: 'signedOut' }]);
  });

  it('delivers the known events to the listener', () => {
    const port = fakePort();
    const channel = createSessionChannel('test', () => port);
    const received: SessionEvent[] = [];
    channel?.subscribe((event) => received.push(event));

    port.emit({ type: 'signedIn' });
    port.emit({ type: 'signedOut' });

    expect(received).toEqual(['signedIn', 'signedOut']);
  });

  it.each([null, 'signedIn', { type: 'promote' }, { type: 1 }])('ignores the unknown message %j', (data) => {
    const port = fakePort();
    const channel = createSessionChannel('test', () => port);
    const listener = vi.fn();
    channel?.subscribe(listener);

    port.emit(data);

    expect(listener).not.toHaveBeenCalled();
  });

  it('stops delivering after unsubscribing and closes the port', () => {
    const port = fakePort();
    const channel = createSessionChannel('test', () => port);
    const listener = vi.fn();
    const unsubscribe = channel?.subscribe(listener);

    unsubscribe?.();
    port.emit({ type: 'signedOut' });
    channel?.close();

    expect(listener).not.toHaveBeenCalled();
    expect(port.closed()).toBe(true);
  });
});
