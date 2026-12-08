import type { IncomingHttpHeaders } from 'node:http';
import { CSRF_HEADER_NAME, CSRF_HEADER_VALUE } from '@baseball-tournaments/contracts/core';
import { describe, expect, it } from '@jest/globals';
import type { ExecutionContext } from '@nestjs/common';
import { AppError } from '../../../../src/common/errors/app-error';
import { CsrfGuard, passesCsrfCheck } from '../../../../src/core/auth/csrf.guard';
import type { AppConfigService } from '../../../../src/core/config/app-config.service';

const ALLOWED_ORIGIN = 'http://localhost:5173';
const FOREIGN_ORIGIN = 'http://fake-evil.example';
const ALLOWED: ReadonlySet<string> = new Set([ALLOWED_ORIGIN]);
const WITH_HEADER: IncomingHttpHeaders = { [CSRF_HEADER_NAME]: CSRF_HEADER_VALUE };

function notUsed(): never {
  throw new Error('fake ExecutionContext: not used by the guard');
}

/** A context holding a fake request; the guard only reads `switchToHttp().getRequest()`. */
function contextWith(headers: IncomingHttpHeaders): ExecutionContext {
  const request = { headers };
  const context: Partial<ExecutionContext> = {
    switchToHttp: () => ({ getRequest: () => request as never, getResponse: notUsed, getNext: notUsed }),
  };
  return context as ExecutionContext;
}

function guard(): CsrfGuard {
  const config: Pick<AppConfigService, 'corsOrigins'> = { corsOrigins: [ALLOWED_ORIGIN] };
  return new CsrfGuard(config as AppConfigService);
}

describe('passesCsrfCheck', () => {
  it('rejects a request without the custom header', () => {
    expect(passesCsrfCheck({ origin: ALLOWED_ORIGIN }, ALLOWED)).toBe(false);
  });

  it('rejects the custom header with another value', () => {
    expect(passesCsrfCheck({ [CSRF_HEADER_NAME]: 'XMLHttpRequest' }, ALLOWED)).toBe(false);
  });

  it('accepts an Origin of the allow-list', () => {
    expect(passesCsrfCheck({ ...WITH_HEADER, origin: ALLOWED_ORIGIN }, ALLOWED)).toBe(true);
  });

  it('rejects a foreign Origin, even with a same-origin Sec-Fetch-Site', () => {
    const headers = { ...WITH_HEADER, origin: FOREIGN_ORIGIN, 'sec-fetch-site': 'same-origin' };

    expect(passesCsrfCheck(headers, ALLOWED)).toBe(false);
  });

  it('rejects Origin: null', () => {
    expect(passesCsrfCheck({ ...WITH_HEADER, origin: 'null' }, ALLOWED)).toBe(false);
  });

  it.each(['same-origin', 'none'])('accepts Sec-Fetch-Site %s without Origin', (value) => {
    expect(passesCsrfCheck({ ...WITH_HEADER, 'sec-fetch-site': value }, ALLOWED)).toBe(true);
  });

  it.each(['cross-site', 'same-site'])('rejects Sec-Fetch-Site %s without Origin', (value) => {
    expect(passesCsrfCheck({ ...WITH_HEADER, 'sec-fetch-site': value }, ALLOWED)).toBe(false);
  });

  it('accepts a non-browser client that sends neither Origin nor Sec-Fetch-Site', () => {
    expect(passesCsrfCheck(WITH_HEADER, ALLOWED)).toBe(true);
  });
});

describe('CsrfGuard', () => {
  it('lets a request that passes the checks through', () => {
    expect(guard().canActivate(contextWith({ ...WITH_HEADER, origin: ALLOWED_ORIGIN }))).toBe(true);
  });

  it('throws 403 CSRF_CHECK_FAILED for a request that fails them', () => {
    let error: unknown;
    try {
      guard().canActivate(contextWith({ origin: ALLOWED_ORIGIN }));
    } catch (caught) {
      error = caught;
    }

    expect(error).toBeInstanceOf(AppError);
    expect(error).toMatchObject({ code: 'CSRF_CHECK_FAILED', status: 403 });
  });
});
