import { CSRF_HEADER_NAME, CSRF_HEADER_VALUE } from '@baseball-tournaments/contracts/core';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ApiError } from '../../../src/core/http/api-error';
import { createHttpClient, type HttpClient } from '../../../src/core/http/http-client';

interface FakeFetch {
  fetchFn: typeof fetch;
  calls: { url: string; init: RequestInit }[];
}

function fakeFetch(respond: () => Response | Promise<Response>): FakeFetch {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetchFn: typeof fetch = (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    calls.push({ url, init: init ?? {} });
    return Promise.resolve(respond());
  };
  return { fetchFn, calls };
}

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', ...headers },
  });
}

function clientWith(fake: FakeFetch): HttpClient {
  return createHttpClient({ baseUrl: '/api', fetchFn: fake.fetchFn });
}

function headersOf(fake: FakeFetch): Record<string, string> {
  return (fake.calls[0]?.init.headers ?? {}) as Record<string, string>;
}

async function caught(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error: unknown) {
    return error;
  }
  throw new Error('Expected the promise to reject.');
}

const serverText = 'stack trace at db-internal-host:27017';

describe('createHttpClient', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('returns the parsed JSON of a successful response', async () => {
    const fake = fakeFetch(() => jsonResponse({ status: 'ok' }));

    const result = await clientWith(fake).get('/health');

    expect(result).toEqual({ status: 'ok' });
    expect(fake.calls[0]?.url).toBe('/api/health');
    expect(fake.calls[0]?.init.method).toBe('GET');
  });

  it('returns undefined for a 204 response', async () => {
    const fake = fakeFetch(() => new Response(null, { status: 204 }));

    const result = await clientWith(fake).delete('/teams/1');

    expect(result).toBeUndefined();
    expect(fake.calls[0]?.init.method).toBe('DELETE');
  });

  it('returns undefined for a 200 response with an empty body', async () => {
    const fake = fakeFetch(() => new Response('', { status: 200 }));

    const result = await clientWith(fake).post('/logout');

    expect(result).toBeUndefined();
  });

  it('rejects a successful response that is not JSON as UNEXPECTED_RESPONSE', async () => {
    const fake = fakeFetch(
      () => new Response(`<html>${serverText}</html>`, { status: 200, headers: { 'content-type': 'text/html' } }),
    );

    const error = await caught(clientWith(fake).get('/teams'));

    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).code).toBe('UNEXPECTED_RESPONSE');
    expect((error as ApiError).status).toBe(200);
  });

  it('rejects a successful JSON response with an unparseable body as UNEXPECTED_RESPONSE', async () => {
    const fake = fakeFetch(
      () => new Response('{not json', { status: 200, headers: { 'content-type': 'application/json' } }),
    );

    const error = await caught(clientWith(fake).get('/teams'));

    expect((error as ApiError).code).toBe('UNEXPECTED_RESPONSE');
  });

  it('turns an error body into an ApiError with code, status, details and request id', async () => {
    const details = { fields: [{ field: 'name', constraints: ['isString'] }] };
    const fake = fakeFetch(() =>
      jsonResponse({ code: 'VALIDATION_FAILED', message: serverText, details }, 400, { 'x-request-id': 'req-42' }),
    );

    const error = await caught(clientWith(fake).post('/teams', { body: { name: 1 } }));

    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 400, code: 'VALIDATION_FAILED', details, requestId: 'req-42' });
    expect(JSON.stringify(error)).not.toContain(serverText);
    expect((error as ApiError).message).not.toContain(serverText);
  });

  it('keeps the code and drops details that are not a plain object', async () => {
    const fake = fakeFetch(() => jsonResponse({ code: 'CONFLICT', details: [serverText] }, 409));

    const error = await caught(clientWith(fake).get('/teams'));

    expect(error).toMatchObject({ status: 409, code: 'CONFLICT' });
    expect((error as ApiError).details).toBeUndefined();
    expect(JSON.stringify(error)).not.toContain(serverText);
  });

  it('turns an error body with a non-string message into UNEXPECTED_RESPONSE', async () => {
    const fake = fakeFetch(() => jsonResponse({ code: 'CONFLICT', message: 42 }, 409));

    const error = await caught(clientWith(fake).get('/teams'));

    expect(error).toMatchObject({ status: 409, code: 'UNEXPECTED_RESPONSE' });
  });

  it('keeps the code and drops null details', async () => {
    const fake = fakeFetch(() => jsonResponse({ code: 'CONFLICT', details: null }, 409));

    const error = await caught(clientWith(fake).get('/teams'));

    expect(error).toMatchObject({ status: 409, code: 'CONFLICT' });
    expect((error as ApiError).details).toBeUndefined();
  });

  it('turns an HTML error page into UNEXPECTED_RESPONSE without the server text', async () => {
    const fake = fakeFetch(
      () =>
        new Response(`<html>${serverText}</html>`, {
          status: 502,
          headers: { 'content-type': 'text/html', 'x-request-id': 'req-7' },
        }),
    );

    const error = await caught(clientWith(fake).get('/teams'));

    expect(error).toMatchObject({ status: 502, code: 'UNEXPECTED_RESPONSE', requestId: 'req-7' });
    expect((error as ApiError).message).not.toContain(serverText);
    expect(JSON.stringify(error)).not.toContain(serverText);
  });

  it('turns a JSON error body without a code into UNEXPECTED_RESPONSE', async () => {
    const fake = fakeFetch(() => jsonResponse({ error: serverText }, 500));

    const error = await caught(clientWith(fake).get('/teams'));

    expect(error).toMatchObject({ status: 500, code: 'UNEXPECTED_RESPONSE' });
    expect((error as ApiError).requestId).toBeUndefined();
  });

  it('turns a fetch TypeError into NETWORK_ERROR with status 0', async () => {
    const fetchFn: typeof fetch = () => Promise.reject(new TypeError(`Failed to fetch ${serverText}`));
    const client = createHttpClient({ baseUrl: '/api', fetchFn });

    const error = await caught(client.get('/teams'));

    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 0, code: 'NETWORK_ERROR' });
    expect((error as ApiError).message).not.toContain(serverText);
  });

  it('re-throws an AbortError as is', async () => {
    const abortError = new DOMException('The operation was aborted.', 'AbortError');
    const fetchFn: typeof fetch = () => Promise.reject(abortError);
    const client = createHttpClient({ baseUrl: '/api', fetchFn });

    const error = await caught(client.get('/teams'));

    expect(error).toBe(abortError);
  });

  it('re-throws the abort reason of an aborted signal as is', async () => {
    const controller = new AbortController();
    const reason = new TypeError('cancelled by the caller');
    controller.abort(reason);
    const fetchFn: typeof fetch = () => Promise.reject(reason);
    const client = createHttpClient({ baseUrl: '/api', fetchFn });

    const error = await caught(client.get('/teams', { signal: controller.signal }));

    expect(error).toBe(reason);
  });

  it('passes the signal to fetch', async () => {
    const controller = new AbortController();
    const fake = fakeFetch(() => jsonResponse({}));

    await clientWith(fake).get('/teams', { signal: controller.signal });

    expect(fake.calls[0]?.init.signal).toBe(controller.signal);
  });

  it('re-throws an unknown fetch failure as is', async () => {
    const failure = new RangeError('bug');
    const fetchFn: typeof fetch = () => Promise.reject(failure);
    const client = createHttpClient({ baseUrl: '/api', fetchFn });

    const error = await caught(client.get('/teams'));

    expect(error).toBe(failure);
  });

  it.each(['get', 'post', 'put', 'patch', 'delete'] as const)('always sends the cookies with %s', async (method) => {
    const fake = fakeFetch(() => new Response(null, { status: 204 }));

    await clientWith(fake)[method]('/teams');

    expect(fake.calls[0]?.init.credentials).toBe('include');
    expect(headersOf(fake).Accept).toBe('application/json');
  });

  it.each(['get', 'post', 'put', 'patch', 'delete'] as const)('sends the CSRF header with %s', async (method) => {
    const fake = fakeFetch(() => new Response(null, { status: 204 }));

    await clientWith(fake)[method]('/teams');

    expect(headersOf(fake)[CSRF_HEADER_NAME]).toBe(CSRF_HEADER_VALUE);
  });

  it('sends a JSON body with its Content-Type', async () => {
    const fake = fakeFetch(() => jsonResponse({ id: '1' }, 201));

    await clientWith(fake).patch('/teams/1', { body: { name: 'Team A' } });

    expect(fake.calls[0]?.init.method).toBe('PATCH');
    expect(fake.calls[0]?.init.body).toBe('{"name":"Team A"}');
    expect(headersOf(fake)['Content-Type']).toBe('application/json');
  });

  it('sends no body and no Content-Type without a body', async () => {
    const fake = fakeFetch(() => jsonResponse({ id: '1' }, 201));

    await clientWith(fake).put('/teams/1');

    expect(fake.calls[0]?.init.body).toBeUndefined();
    expect(headersOf(fake)).not.toHaveProperty('Content-Type');
  });

  it('encodes the query and skips undefined values', async () => {
    const fake = fakeFetch(() => jsonResponse([]));

    await clientWith(fake).get('/teams', {
      query: { search: 'Los Tigres & Co', page: 2, active: true, limit: undefined },
    });

    expect(fake.calls[0]?.url).toBe('/api/teams?search=Los+Tigres+%26+Co&page=2&active=true');
  });

  it('omits the question mark when every query value is undefined', async () => {
    const fake = fakeFetch(() => jsonResponse([]));

    await clientWith(fake).get('/teams', { query: { page: undefined } });

    expect(fake.calls[0]?.url).toBe('/api/teams');
  });

  it('joins the base URL and the path without a double slash', async () => {
    const fake = fakeFetch(() => jsonResponse({}));
    const client = createHttpClient({ baseUrl: 'https://api.example.test/api/', fetchFn: fake.fetchFn });

    await client.get('/health');

    expect(fake.calls[0]?.url).toBe('https://api.example.test/api/health');
  });

  it.each([
    ['an absolute URL', 'https://evil.example.test/steal'],
    ['a protocol-relative URL', '//evil.example.test/steal'],
    ['a path without a leading slash', 'teams'],
    ['a path with a backslash', '/\\evil.example.test'],
    ['a path with a query', '/teams?page=2'],
  ])('rejects %s without calling fetch', async (_label: string, path: string) => {
    const fake = fakeFetch(() => jsonResponse({}));

    const error = await caught(clientWith(fake).get(path));

    expect(error).toBeInstanceOf(Error);
    expect(error).not.toBeInstanceOf(ApiError);
    expect(fake.calls).toHaveLength(0);
  });

  it('calls the global fetch bound to globalThis by default', async () => {
    // A regular function (not an arrow) so the mock records the `this` it was called with.
    const globalFetch = vi.fn(function (): Promise<Response> {
      return Promise.resolve(jsonResponse({ status: 'ok' }));
    });
    vi.stubGlobal('fetch', globalFetch);
    const client = createHttpClient({ baseUrl: '/api' });

    const result = await client.get('/health');

    expect(result).toEqual({ status: 'ok' });
    expect(globalFetch).toHaveBeenCalledOnce();
    expect(globalFetch.mock.contexts[0]).toBe(globalThis);
  });
});

describe('createHttpClient security and edge cases', () => {
  const appOrigin = 'https://app.example.test';

  function originOf(url: string | undefined): string {
    return new URL(url ?? '', `${appOrigin}/`).origin;
  }

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it.each([
    ['a tab before a protocol-relative URL', '\t//evil.example.test'],
    ['a scheme without slashes', 'https:evil.example.test'],
    ['an uppercase absolute URL', 'HTTP://evil.example.test'],
    ['a slash and a backslash', '/\\/evil.example.test'],
    ['a newline inside the path', '/\n/evil.example.test'],
    ['a hash', '/teams#x'],
    ['an empty path', ''],
    ['dot-dot segments', '/../../evil.example.test'],
    ['a dot-dot segment in the middle', '/teams/../admin'],
    ['a single dot segment', '/a/./b'],
    ['a trailing dot-dot segment', '/teams/..'],
    ['percent-encoded dot-dot segments', '/%2e%2e/admin'],
    ['uppercase percent-encoded dots', '/%2E%2E/admin'],
    ['a mixed encoded dot-dot segment', '/teams/.%2E/admin'],
    ['a percent-encoded single dot', '/a/%2e/b'],
    ['a dot-dot segment followed by a C0 control', '/..\u0001'],
    ['a NUL character', '/teams\u0000'],
    ['a tab inside the path', '/a\tb'],
    ['a DEL character', '/a\x7f'],
  ])('rejects %s without calling fetch', async (_label: string, path: string) => {
    const fake = fakeFetch(() => jsonResponse({}));

    const error = await caught(clientWith(fake).get(path));

    expect(error).toBeInstanceOf(Error);
    expect(error).not.toBeInstanceOf(ApiError);
    expect(fake.calls).toHaveLength(0);
  });

  it.each([
    ['an encoded double slash', '/%2F%2Fevil.example.test'],
    ['an at sign', '/@evil.example.test'],
  ])('keeps %s on the app origin with a path base URL', async (_label: string, path: string) => {
    const fake = fakeFetch(() => jsonResponse({}));

    await clientWith(fake).get(path);

    expect(originOf(fake.calls[0]?.url)).toBe(appOrigin);
  });

  it.each([
    ['an encoded double slash', '/%2F%2Fevil.example.test'],
    ['an at sign', '/@evil.example.test'],
  ])('keeps %s on the API origin with an absolute base URL', async (_label: string, path: string) => {
    const fake = fakeFetch(() => jsonResponse({}));
    const client = createHttpClient({ baseUrl: 'https://api.example.test', fetchFn: fake.fetchFn });

    await client.get(path);

    expect(originOf(fake.calls[0]?.url)).toBe('https://api.example.test');
  });

  it.each([
    ['a trailing control character after a dot-dot segment', '/..'],
    ['a trailing unit separator after a dot-dot segment', '/..'],
  ])('rejects %s that the URL parser would resolve above the base', async (_label: string, path: string) => {
    // The URL parser strips trailing C0 controls, so `..` becomes `..` only after parsing.
    const fake = fakeFetch(() => jsonResponse({}));

    const error = await caught(clientWith(fake).get(path));

    expect(error).toBeInstanceOf(Error);
    expect(error).not.toBeInstanceOf(ApiError);
    expect(fake.calls).toHaveLength(0);
  });

  it('rejects a trailing control character after a dot-dot segment with an absolute base URL', async () => {
    const fake = fakeFetch(() => jsonResponse({}));
    const client = createHttpClient({ baseUrl: 'https://api.example.test/v1', fetchFn: fake.fetchFn });

    const error = await caught(client.get('/..'));

    expect(error).toBeInstanceOf(Error);
    expect(fake.calls).toHaveLength(0);
  });

  it.each([
    ['a double-encoded dot-dot segment', '/%252e%252e/admin', '/api/%252e%252e/admin'],
    ['a dot-dot followed by an encoded slash', '/..%2f/admin', '/api/..%2f/admin'],
  ])('sends %s as a literal segment below the base', async (_label: string, path: string, expected: string) => {
    const fake = fakeFetch(() => jsonResponse({}));

    await clientWith(fake).get(path);

    expect(fake.calls[0]?.url).toBe(expected);
    expect(new URL(fake.calls[0]?.url ?? '', `${appOrigin}/`).pathname.startsWith('/api/')).toBe(true);
  });

  it('accepts dots inside a segment name', async () => {
    const fake = fakeFetch(() => jsonResponse({}));

    await clientWith(fake).get('/files/report.v2..json');

    expect(fake.calls[0]?.url).toBe('/api/files/report.v2..json');
  });

  it('rejects a successful response with a body and no Content-Type as UNEXPECTED_RESPONSE', async () => {
    // A byte body gets no automatic Content-Type, unlike a string body.
    const fake = fakeFetch(() => new Response(new TextEncoder().encode('{"id":"1"}'), { status: 200 }));

    const error = await caught(clientWith(fake).get('/teams'));

    expect(error).toMatchObject({ status: 200, code: 'UNEXPECTED_RESPONSE' });
  });

  it('rejects a path that resolves to another origin through a base URL the env would refuse', async () => {
    // The inner `https:/evil...` of a blob URL parses as another origin: only the second check sees it.
    const fake = fakeFetch(() => jsonResponse({}));
    const client = createHttpClient({ baseUrl: 'blob:https:', fetchFn: fake.fetchFn });

    const error = await caught(client.get('/evil.example.test/steal'));

    expect(error).toBeInstanceOf(Error);
    expect(error).not.toBeInstanceOf(ApiError);
    expect(fake.calls).toHaveLength(0);
  });

  it('keeps a path on the app origin when the base URL is the origin root', async () => {
    const fake = fakeFetch(() => jsonResponse({}));
    const client = createHttpClient({ baseUrl: '', fetchFn: fake.fetchFn });

    await client.get('/health');

    expect(fake.calls[0]?.url).toBe('/health');
  });

  it('ignores extra options that try to change credentials or headers', async () => {
    const fake = fakeFetch(() => jsonResponse({}));
    const options = { query: {}, credentials: 'omit', headers: { Cookie: 'stolen=1' } };

    await clientWith(fake).get('/teams', options);

    expect(fake.calls[0]?.init.credentials).toBe('include');
    expect(headersOf(fake)).toEqual({ Accept: 'application/json', 'x-requested-with': 'fetch' });
  });

  it('sends zero, false and empty query values', async () => {
    const fake = fakeFetch(() => jsonResponse([]));

    await clientWith(fake).get('/teams', { query: { page: 0, active: false, name: '' } });

    expect(fake.calls[0]?.url).toBe('/api/teams?page=0&active=false&name=');
  });

  it('accepts a +json content type', async () => {
    const fake = fakeFetch(
      () => new Response('{"title":"x"}', { status: 200, headers: { 'content-type': 'application/problem+json' } }),
    );

    const result = await clientWith(fake).get('/teams');

    expect(result).toEqual({ title: 'x' });
  });

  it('accepts an uppercase JSON content type with parameters', async () => {
    const fake = fakeFetch(
      () => new Response('[1]', { status: 200, headers: { 'content-type': 'Application/JSON ; charset=UTF-8' } }),
    );

    const result = await clientWith(fake).get('/teams');

    expect(result).toEqual([1]);
  });

  it('returns undefined for a 205 response', async () => {
    const fake = fakeFetch(() => new Response(null, { status: 205 }));

    const result = await clientWith(fake).post('/reset');

    expect(result).toBeUndefined();
  });

  it('turns an error status with an empty body into UNEXPECTED_RESPONSE', async () => {
    const fake = fakeFetch(() => new Response('', { status: 503 }));

    const error = await caught(clientWith(fake).get('/teams'));

    expect(error).toMatchObject({ status: 503, code: 'UNEXPECTED_RESPONSE' });
  });

  it('turns an error body with a blank code into UNEXPECTED_RESPONSE', async () => {
    const fake = fakeFetch(() => jsonResponse({ code: '   ', message: serverText }, 500));

    const error = await caught(clientWith(fake).get('/teams'));

    expect(error).toMatchObject({ status: 500, code: 'UNEXPECTED_RESPONSE' });
  });

  it('turns a TypeError while reading the body into NETWORK_ERROR', async () => {
    const response = new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } });
    vi.spyOn(response, 'text').mockRejectedValue(new TypeError('connection reset'));
    const fake = fakeFetch(() => response);

    const error = await caught(clientWith(fake).get('/teams'));

    expect(error).toMatchObject({ status: 0, code: 'NETWORK_ERROR' });
  });

  it('maps a network TypeError to NETWORK_ERROR when the signal is not aborted', async () => {
    const controller = new AbortController();
    const fetchFn: typeof fetch = () => Promise.reject(new TypeError('Failed to fetch'));
    const client = createHttpClient({ baseUrl: '/api', fetchFn });

    const error = await caught(client.get('/teams', { signal: controller.signal }));

    expect(error).toMatchObject({ status: 0, code: 'NETWORK_ERROR' });
  });

  it('re-throws the abort error when the signal aborts during the call', async () => {
    const controller = new AbortController();
    const fetchFn: typeof fetch = (_input, init) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          reject(init.signal?.reason as Error);
        });
      });
    const client = createHttpClient({ baseUrl: '/api', fetchFn });

    const pending = caught(client.get('/teams', { signal: controller.signal }));
    controller.abort();
    const error = await pending;

    expect(error).toBe(controller.signal.reason);
    expect((error as DOMException).name).toBe('AbortError');
  });

  it('re-throws a timeout reason as is', async () => {
    const controller = new AbortController();
    const timeout = new DOMException('The operation timed out.', 'TimeoutError');
    controller.abort(timeout);
    const fetchFn: typeof fetch = () => Promise.reject(timeout);
    const client = createHttpClient({ baseUrl: '/api', fetchFn });

    const error = await caught(client.get('/teams', { signal: controller.signal }));

    expect(error).toBe(timeout);
  });
});
