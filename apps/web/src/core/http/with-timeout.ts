import { ApiError } from './api-error';
import { WEB_ERROR_CODES } from './error-codes';

/**
 * Runs a request with an abort signal that fires after `timeoutMs`: no answer in time is like a
 * dropped connection, so it rejects with `NETWORK_ERROR`. A timer (not `AbortSignal.timeout`) that is
 * always cleared in `finally`, so no timer outlives the request, whatever the outcome.
 */
export async function withTimeout<T>(timeoutMs: number, send: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const timeout = new AbortController();
  const timer = setTimeout(() => {
    timeout.abort(new DOMException('The request timed out.', 'TimeoutError'));
  }, timeoutMs);
  try {
    return await send(timeout.signal);
  } catch (error: unknown) {
    if (timeout.signal.aborted) {
      throw new ApiError({ status: 0, code: WEB_ERROR_CODES.NETWORK_ERROR });
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
}
