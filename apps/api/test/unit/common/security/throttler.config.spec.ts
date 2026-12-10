import { describe, expect, it } from '@jest/globals';
import type { ExecutionContext } from '@nestjs/common';
import { EDGE_CLIENT_IP_HEADER, EDGE_PROXY_SECRET_HEADER } from '../../../../src/common/security/edge-proxy-headers';
import {
  AUTH_THROTTLER_NAME,
  AuthThrottle,
  buildThrottlerOptions,
  createThrottleTracker,
  isAuthThrottled,
} from '../../../../src/common/security/throttler.config';

class FakeController {
  @AuthThrottle()
  throttled(): void {
    return undefined;
  }

  plain(): void {
    return undefined;
  }
}

function notUsed(): never {
  throw new Error('fake ExecutionContext: not used by the throttler config');
}

/** A context of a route of `FakeController`; only `getHandler` and `getClass` are read. */
function contextFor(method: 'throttled' | 'plain'): ExecutionContext {
  const handler: unknown = Reflect.get(FakeController.prototype, method);
  if (typeof handler !== 'function') throw new Error(`expected ${method} to be a method`);
  const context: Partial<ExecutionContext> = {
    getHandler: () => handler,
    getClass: () => FakeController as never,
    switchToHttp: notUsed,
  };
  return context as ExecutionContext;
}

const CONFIG = {
  rateLimit: { ttlMs: 60_000, limit: 100 },
  authRateLimit: { ttlMs: 900_000, limit: 10 },
  edgeProxy: { secret: undefined },
};

/** Test-only fake secrets (32+ characters). Never real keys. */
const FAKE_EDGE_SECRET = 'fake-edge-proxy-secret-xxxxxxxxxxxxxxxx';
const OTHER_FAKE_EDGE_SECRET = 'fake-edge-proxy-secret-yyyyyyyyyyyyyyyy';

/** The connection IP of the requests (the edge proxy's egress IP when it is in front). */
const PROXY_IP = '198.51.100.1';
const CLIENT_IP = '203.0.113.7';

describe('throttler config', () => {
  it('builds the global throttler and the auth throttler from the config', () => {
    const options = buildThrottlerOptions(CONFIG);

    if (Array.isArray(options)) throw new Error('expected module options');
    expect(options.throttlers).toMatchObject([
      { ttl: 60_000, limit: 100 },
      { name: AUTH_THROTTLER_NAME, ttl: 900_000, limit: 10 },
    ]);
    expect(options.getTracker).toEqual(expect.any(Function));
  });

  it('tracks with the edge proxy config', async () => {
    const options = buildThrottlerOptions({ ...CONFIG, edgeProxy: { secret: FAKE_EDGE_SECRET } });
    if (Array.isArray(options)) throw new Error('expected module options');
    const getTracker = options.getTracker;
    if (getTracker === undefined) throw new Error('expected a tracker');
    const headers = { [EDGE_PROXY_SECRET_HEADER]: FAKE_EDGE_SECRET, [EDGE_CLIENT_IP_HEADER]: CLIENT_IP };

    expect(await getTracker({ ip: PROXY_IP, headers }, contextFor('plain'))).toBe(CLIENT_IP);
  });

  it('applies the auth throttler only to routes marked with @AuthThrottle', async () => {
    const options = buildThrottlerOptions(CONFIG);
    if (Array.isArray(options)) throw new Error('expected module options');
    const skipIf = options.throttlers[1]?.skipIf;
    if (skipIf === undefined) throw new Error('expected skipIf on the auth throttler');

    expect(await skipIf(contextFor('throttled'))).toBe(false);
    expect(await skipIf(contextFor('plain'))).toBe(true);
    expect(isAuthThrottled(contextFor('throttled'))).toBe(true);
  });
});

describe('createThrottleTracker', () => {
  const withoutSecret = createThrottleTracker({ edgeProxy: { secret: undefined } });
  const withSecret = createThrottleTracker({ edgeProxy: { secret: FAKE_EDGE_SECRET } });
  const edgeHeaders = (secret: unknown, clientIp: unknown): Record<string, unknown> => ({
    [EDGE_PROXY_SECRET_HEADER]: secret,
    [EDGE_CLIENT_IP_HEADER]: clientIp,
  });

  it('tracks clients by IP', () => {
    expect(withoutSecret({ ip: CLIENT_IP })).toBe(CLIENT_IP);
  });

  it('tracks a request without an IP under one shared key', () => {
    expect(withoutSecret({})).toBe(withoutSecret({ ip: undefined }));
  });

  it('groups IPv6 clients by /64 subnet', () => {
    expect(withoutSecret({ ip: '2001:db8:1:2:aaaa::1' })).toBe(withoutSecret({ ip: '2001:db8:1:2:bbbb::2' }));
    expect(withoutSecret({ ip: '2001:db8:1:2::1' })).not.toBe(withoutSecret({ ip: '2001:db8:1:3::1' }));
  });

  it('ignores the edge headers when no secret is configured', () => {
    const tracker = withoutSecret({ ip: PROXY_IP, headers: edgeHeaders(FAKE_EDGE_SECRET, CLIENT_IP) });

    expect(tracker).toBe(PROXY_IP);
  });

  it('uses the client IP of the edge proxy when its secret matches', () => {
    const tracker = withSecret({ ip: PROXY_IP, headers: edgeHeaders(FAKE_EDGE_SECRET, CLIENT_IP) });

    expect(tracker).toBe(CLIENT_IP);
  });

  it('groups an IPv6 client IP of the edge proxy by /64 subnet', () => {
    const first = withSecret({ ip: PROXY_IP, headers: edgeHeaders(FAKE_EDGE_SECRET, '2001:db8:1:2:aaaa::1') });
    const second = withSecret({ ip: PROXY_IP, headers: edgeHeaders(FAKE_EDGE_SECRET, '2001:db8:1:2:bbbb::2') });

    expect(first).toBe(second);
    expect(first).not.toBe(PROXY_IP);
  });

  it('tracks an IPv4-mapped IPv6 client IP of the edge proxy as its IPv4 address', () => {
    const tracker = withSecret({ ip: PROXY_IP, headers: edgeHeaders(FAKE_EDGE_SECRET, `::ffff:${CLIENT_IP}`) });

    expect(tracker).toBe(CLIENT_IP);
  });

  it('keeps IPv4-mapped clients of the edge proxy in separate buckets', () => {
    const first = withSecret({ ip: PROXY_IP, headers: edgeHeaders(FAKE_EDGE_SECRET, '::ffff:203.0.113.7') });
    const second = withSecret({ ip: PROXY_IP, headers: edgeHeaders(FAKE_EDGE_SECRET, '::ffff:203.0.113.8') });

    expect(first).not.toBe(second);
  });

  it.each([
    ['a secret with surrounding whitespace', ` ${FAKE_EDGE_SECRET} `],
    ['the secret in another letter case', FAKE_EDGE_SECRET.toUpperCase()],
    ['a wrong secret', OTHER_FAKE_EDGE_SECRET],
    ['a prefix of the secret', FAKE_EDGE_SECRET.slice(0, -1)],
    ['an empty secret', ''],
    ['a missing secret', undefined],
    ['an array of secrets', [FAKE_EDGE_SECRET, FAKE_EDGE_SECRET]],
  ])('falls back to req.ip with %s', (_case, secret) => {
    const tracker = withSecret({ ip: PROXY_IP, headers: edgeHeaders(secret, CLIENT_IP) });

    expect(tracker).toBe(PROXY_IP);
  });

  it.each([
    ['an invalid IP', 'fake-not-an-ip'],
    ['an IP with surrounding whitespace', ` ${CLIENT_IP} `],
    ['an IP with a port', `${CLIENT_IP}:4321`],
    ['a list of IPs', `${CLIENT_IP}, 203.0.113.8`],
    ['an empty IP', ''],
    ['a missing IP', undefined],
    ['an array of IPs', [CLIENT_IP]],
  ])('falls back to req.ip with the right secret and %s', (_case, clientIp) => {
    const tracker = withSecret({ ip: PROXY_IP, headers: edgeHeaders(FAKE_EDGE_SECRET, clientIp) });

    expect(tracker).toBe(PROXY_IP);
  });

  it('falls back to req.ip when the request has no headers', () => {
    expect(withSecret({ ip: PROXY_IP })).toBe(PROXY_IP);
  });
});
