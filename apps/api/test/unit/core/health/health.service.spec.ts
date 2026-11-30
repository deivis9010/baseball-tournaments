import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { AppError } from '../../../../src/common/errors/app-error';
import { HEALTH_PING_TIMEOUT_MS } from '../../../../src/core/health/health.constants';
import { type HealthConnection, HealthService } from '../../../../src/core/health/health.service';

const CONNECTED = 1;
const DISCONNECTED = 0;

/** A fake connection whose ping runs `ping`. */
function fakeConnection(ping: () => Promise<unknown>, readyState = CONNECTED): HealthConnection {
  return { readyState, db: { command: ping } };
}

/** The error `check()` threw, so its fields can be asserted. */
async function errorOf(service: HealthService): Promise<unknown> {
  try {
    await service.check();
  } catch (error: unknown) {
    return error;
  }
  throw new Error('expected check() to throw');
}

describe('HealthService', () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  it('reports mongo up when the ping succeeds', async () => {
    const service = new HealthService(fakeConnection(() => Promise.resolve({ ok: 1 })));

    const result = await service.check();

    expect(result).toEqual({ status: 'ok', checks: { mongo: 'up' } });
  });

  it('answers 503 SERVICE_UNAVAILABLE without pinging when the connection is not connected', async () => {
    const ping = jest.fn(() => Promise.resolve({ ok: 1 }));
    const service = new HealthService(fakeConnection(ping, DISCONNECTED));

    const error = await errorOf(service);

    expect(error).toBeInstanceOf(AppError);
    expect(error).toMatchObject({ code: 'SERVICE_UNAVAILABLE', status: 503, details: { checks: { mongo: 'down' } } });
    expect(ping).not.toHaveBeenCalled();
  });

  it('answers 503 when the connection has no database handle', async () => {
    const service = new HealthService({ readyState: CONNECTED, db: undefined });

    const error = await errorOf(service);

    expect(error).toMatchObject({ code: 'SERVICE_UNAVAILABLE', status: 503 });
  });

  it('answers 503 without the driver message when the ping rejects', async () => {
    const service = new HealthService(
      fakeConnection(() => Promise.reject(new Error('connect ECONNREFUSED fake-host:27019'))),
    );

    const error = await errorOf(service);

    expect(error).toMatchObject({ code: 'SERVICE_UNAVAILABLE', status: 503, message: '' });
    expect(JSON.stringify(error)).not.toContain('fake-host');
  });

  it('answers 503 when the ping takes longer than the timeout', async () => {
    jest.useFakeTimers();
    const service = new HealthService(fakeConnection(() => new Promise<never>(() => undefined)));

    const pending = errorOf(service);
    await jest.advanceTimersByTimeAsync(HEALTH_PING_TIMEOUT_MS);

    await expect(pending).resolves.toMatchObject({ code: 'SERVICE_UNAVAILABLE', status: 503 });
  });

  it('leaves no timer behind after a successful ping', async () => {
    jest.useFakeTimers();
    const service = new HealthService(fakeConnection(() => Promise.resolve({ ok: 1 })));

    await service.check();

    expect(jest.getTimerCount()).toBe(0);
  });

  it('leaves no timer behind after a failed ping', async () => {
    jest.useFakeTimers();
    const service = new HealthService(fakeConnection(() => Promise.reject(new Error('fake'))));

    await errorOf(service);

    expect(jest.getTimerCount()).toBe(0);
  });
});
