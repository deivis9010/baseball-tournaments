// @vitest-environment node
import { COMMON_ERROR_CODES } from '@baseball-tournaments/contracts/core';
import { describe, expect, it } from 'vitest';

import {
  type ApiProxyEnv,
  EDGE_CLIENT_IP_HEADER,
  EDGE_PROXY_SECRET_HEADER,
  isIpAddress,
  proxyToApi,
  type ProxyFetch,
} from '../../edge/api-proxy';

const API_ORIGIN = 'https://api.example.test';
const WEB_ORIGIN = 'https://web.example.test';
// Invented test value, built at runtime so secret scanners do not flag it.
const SECRET = ['test', 'proxy', 'secret', 'value', 'long', 'enough'].join('-');
const ENV: ApiProxyEnv = { API_ORIGIN, EDGE_PROXY_SECRET: SECRET };

interface FakeUpstream {
  readonly fetchFn: ProxyFetch;
  readonly requests: Request[];
}

function fakeUpstream(respond: () => Response = () => new Response('ok')): FakeUpstream {
  const requests: Request[] = [];
  const fetchFn: ProxyFetch = (request) => {
    requests.push(request);
    return Promise.resolve(respond());
  };
  return { fetchFn, requests };
}

function onlyRequest(upstream: FakeUpstream): Request {
  expect(upstream.requests).toHaveLength(1);
  const [request] = upstream.requests;
  if (request === undefined) {
    throw new Error('no upstream request');
  }
  return request;
}

function webRequest(path: string, init: RequestInit = {}): Request {
  return new Request(`${WEB_ORIGIN}${path}`, init);
}

async function expectErrorBody(response: Response, status: number, code: string): Promise<void> {
  expect(response.status).toBe(status);
  expect(response.headers.get('content-type')).toBe('application/json');
  expect(response.headers.get('cache-control')).toBe('no-store');
  expect(response.headers.get('x-content-type-options')).toBe('nosniff');
  expect(await response.json()).toEqual({ code });
}

describe('proxyToApi', () => {
  describe('target URL', () => {
    it('keeps the path and the query string', async () => {
      const upstream = fakeUpstream();

      await proxyToApi(webRequest('/api/organizations/abc/teams?page=2&q=a%20b'), ENV, upstream.fetchFn);

      expect(onlyRequest(upstream).url).toBe(`${API_ORIGIN}/api/organizations/abc/teams?page=2&q=a%20b`);
    });

    it('proxies the bare /api path', async () => {
      const upstream = fakeUpstream();

      await proxyToApi(webRequest('/api'), ENV, upstream.fetchFn);

      expect(onlyRequest(upstream).url).toBe(`${API_ORIGIN}/api`);
    });

    it.each([
      ['a dot-dot segment', '/api/../admin'],
      ['an encoded dot-dot segment', '/api/%2e%2e/admin'],
      ['a mixed-case encoded dot-dot segment', '/api/%2E%2e/admin'],
      ['a backslash dot-dot segment', '/api\\..\\admin'],
      ['a path outside /api', '/apiary'],
      ['the root path', '/'],
    ])('answers 404 without calling the API for %s', async (_case, path) => {
      const upstream = fakeUpstream();

      const response = await proxyToApi(webRequest(path), ENV, upstream.fetchFn);

      await expectErrorBody(response, 404, COMMON_ERROR_CODES.ROUTE_NOT_FOUND);
      expect(upstream.requests).toHaveLength(0);
    });

    it.each([
      ['an encoded slash dot-dot after /api', '/api%2F..%2Fadmin'],
      ['an encoded backslash dot-dot after /api', '/api%5C..%5Cadmin'],
      ['an upper-case /API prefix', '/API/x'],
      ['a sibling path sharing the prefix', '/api-other/x'],
      ['a longer first segment', '/apix'],
    ])('answers 404 without calling the API for the lookalike %s', async (_case, path) => {
      const upstream = fakeUpstream();

      const response = await proxyToApi(webRequest(path), ENV, upstream.fetchFn);

      await expectErrorBody(response, 404, COMMON_ERROR_CODES.ROUTE_NOT_FOUND);
      expect(upstream.requests).toHaveLength(0);
    });

    it('keeps encoded slashes inside /api as opaque path characters', async () => {
      const upstream = fakeUpstream();

      await proxyToApi(webRequest('/api/%2F..%2Fadmin'), ENV, upstream.fetchFn);

      expect(onlyRequest(upstream).url).toBe(`${API_ORIGIN}/api/%2F..%2Fadmin`);
    });

    it.each([
      ['an @ sign', '/api/x?next=user@evil.example.test'],
      ['a //host value', '/api/x?next=//evil.example.test/path'],
      ['an absolute URL value', '/api/x?next=https://evil.example.test/'],
    ])('stays on the API origin with a query holding %s', async (_case, path) => {
      const upstream = fakeUpstream();

      await proxyToApi(webRequest(path), ENV, upstream.fetchFn);

      const sent = new URL(onlyRequest(upstream).url);
      expect(sent.origin).toBe(API_ORIGIN);
      expect(sent.pathname).toBe('/api/x');
    });

    it('stays on the API origin with a very long path', async () => {
      const upstream = fakeUpstream();
      const path = `/api/${'a/'.repeat(4000)}end`;

      await proxyToApi(webRequest(path), ENV, upstream.fetchFn);

      expect(onlyRequest(upstream).url).toBe(`${API_ORIGIN}${path}`);
    });

    it('never leaves the API origin for a double slash after /api', async () => {
      const upstream = fakeUpstream();

      await proxyToApi(webRequest('/api//evil.example.test/x'), ENV, upstream.fetchFn);

      expect(new URL(onlyRequest(upstream).url).origin).toBe(API_ORIGIN);
    });

    it.each([
      ['a //host path', '//evil.example.test/api/x'],
      ['a backslash host path', '/\\evil.example.test/api/x'],
    ])('never leaves the API origin for %s', async (_case, path) => {
      const upstream = fakeUpstream();
      // `new Request` would resolve `//host` against the web origin, so build the URL by hand.
      const request = new Request(new URL(`${WEB_ORIGIN}/placeholder`));
      Object.defineProperty(request, 'url', { value: `${WEB_ORIGIN}${path}` });

      const response = await proxyToApi(request, ENV, upstream.fetchFn);

      await expectErrorBody(response, 404, COMMON_ERROR_CODES.ROUTE_NOT_FOUND);
      expect(upstream.requests).toHaveLength(0);
    });
  });

  describe('request headers', () => {
    it('keeps the headers the API needs', async () => {
      const upstream = fakeUpstream();
      const headers = {
        origin: WEB_ORIGIN,
        cookie: '__Secure-refresh_token=abc',
        'x-requested-with': 'fetch',
        'content-type': 'application/json',
        authorization: 'Bearer token',
        accept: 'application/json',
      };

      await proxyToApi(webRequest('/api/auth/refresh', { method: 'POST', headers }), ENV, upstream.fetchFn);

      const sent = onlyRequest(upstream).headers;
      for (const [name, value] of Object.entries(headers)) {
        expect(sent.get(name)).toBe(value);
      }
    });

    it('replaces client-forged edge and forwarding headers', async () => {
      const upstream = fakeUpstream();
      const headers = {
        'cf-connecting-ip': '203.0.113.7',
        [EDGE_CLIENT_IP_HEADER]: '198.51.100.1',
        [EDGE_PROXY_SECRET_HEADER]: 'forged',
        'x-edge-other': 'forged',
        'x-forwarded-for': '198.51.100.2',
        'x-forwarded-host': 'evil.example.test',
        'x-real-ip': '198.51.100.3',
        'true-client-ip': '198.51.100.4',
        forwarded: 'for=198.51.100.5',
        'cf-ray': 'abc',
      };

      await proxyToApi(webRequest('/api/x', { headers }), ENV, upstream.fetchFn);

      const sent = onlyRequest(upstream).headers;
      expect(sent.get(EDGE_CLIENT_IP_HEADER)).toBe('203.0.113.7');
      expect(sent.get(EDGE_PROXY_SECRET_HEADER)).toBe(SECRET);
      for (const name of [
        'x-edge-other',
        'x-forwarded-for',
        'x-forwarded-host',
        'x-real-ip',
        'true-client-ip',
        'forwarded',
        'cf-connecting-ip',
        'cf-ray',
      ]) {
        expect(sent.has(name)).toBe(false);
      }
    });

    it('sends no client address when Cloudflare gave none', async () => {
      const upstream = fakeUpstream();

      await proxyToApi(
        webRequest('/api/x', { headers: { [EDGE_CLIENT_IP_HEADER]: '198.51.100.1' } }),
        ENV,
        upstream.fetchFn,
      );

      const sent = onlyRequest(upstream).headers;
      expect(sent.has(EDGE_CLIENT_IP_HEADER)).toBe(false);
      expect(sent.get(EDGE_PROXY_SECRET_HEADER)).toBe(SECRET);
    });

    it('does not forward an invalid connecting address', async () => {
      const upstream = fakeUpstream();

      await proxyToApi(
        webRequest('/api/x', { headers: { 'cf-connecting-ip': '203.0.113.7, 198.51.100.1' } }),
        ENV,
        upstream.fetchFn,
      );

      expect(onlyRequest(upstream).headers.has(EDGE_CLIENT_IP_HEADER)).toBe(false);
    });

    it('forwards an IPv6 connecting address', async () => {
      const upstream = fakeUpstream();

      await proxyToApi(webRequest('/api/x', { headers: { 'cf-connecting-ip': '2001:db8::1' } }), ENV, upstream.fetchFn);

      expect(onlyRequest(upstream).headers.get(EDGE_CLIENT_IP_HEADER)).toBe('2001:db8::1');
    });

    it('drops hop-by-hop headers and the ones named in Connection', async () => {
      const upstream = fakeUpstream();
      const request = webRequest('/api/x', { headers: { 'x-custom-hop': '1', 'x-kept': '1' } });
      // Node's Request forbids setting these through the constructor; the Workers runtime may pass them.
      const incoming = new Headers(request.headers);
      Object.defineProperty(request, 'headers', { value: incoming });
      incoming.set('connection', 'keep-alive, X-Custom-Hop');
      incoming.set('keep-alive', 'timeout=5');
      incoming.set('upgrade', 'websocket');
      incoming.set('te', 'trailers');
      incoming.set('trailer', 'x-checksum');
      incoming.set('proxy-authorization', 'Basic abc');

      await proxyToApi(request, ENV, upstream.fetchFn);

      const sent = onlyRequest(upstream).headers;
      for (const name of [
        'connection',
        'keep-alive',
        'upgrade',
        'te',
        'trailer',
        'proxy-authorization',
        'x-custom-hop',
      ]) {
        expect(sent.has(name)).toBe(false);
      }
      expect(sent.get('x-kept')).toBe('1');
    });
  });

  describe('method and body', () => {
    it.each(['POST', 'PUT', 'PATCH', 'DELETE'])('forwards the %s method and its body', async (method) => {
      const upstream = fakeUpstream();
      const body = JSON.stringify({ name: 'Example' });

      await proxyToApi(webRequest('/api/x', { method, body }), ENV, upstream.fetchFn);

      const sent = onlyRequest(upstream);
      expect(sent.method).toBe(method);
      expect(await sent.text()).toBe(body);
    });

    it.each(['GET', 'HEAD'])('sends no body for %s', async (method) => {
      const upstream = fakeUpstream();

      await proxyToApi(webRequest('/api/x', { method }), ENV, upstream.fetchFn);

      const sent = onlyRequest(upstream);
      expect(sent.method).toBe(method);
      expect(sent.body).toBeNull();
    });

    it('does not follow redirects', async () => {
      const upstream = fakeUpstream(() => new Response(null, { status: 302, headers: { location: '/elsewhere' } }));

      const response = await proxyToApi(webRequest('/api/x'), ENV, upstream.fetchFn);

      expect(onlyRequest(upstream).redirect).toBe('manual');
      expect(response.status).toBe(302);
      expect(response.headers.get('location')).toBe('/elsewhere');
    });
  });

  describe('response', () => {
    it('returns the upstream status, status text, headers and body', async () => {
      const upstream = fakeUpstream(
        () =>
          new Response('{"code":"CONFLICT"}', {
            status: 409,
            statusText: 'Conflict',
            headers: { 'content-type': 'application/json', 'x-request-id': 'req-1' },
          }),
      );

      const response = await proxyToApi(webRequest('/api/x'), ENV, upstream.fetchFn);

      expect(response.status).toBe(409);
      expect(response.statusText).toBe('Conflict');
      expect(response.headers.get('x-request-id')).toBe('req-1');
      expect(await response.text()).toBe('{"code":"CONFLICT"}');
    });

    it('keeps every Set-Cookie header', async () => {
      const upstreamHeaders = new Headers();
      upstreamHeaders.append('set-cookie', '__Secure-refresh_token=a; Path=/api/auth; HttpOnly; Secure');
      upstreamHeaders.append('set-cookie', 'other=b; Path=/; Secure');
      const upstream = fakeUpstream(() => new Response(null, { status: 204, headers: upstreamHeaders }));

      const response = await proxyToApi(webRequest('/api/auth/login', { method: 'POST' }), ENV, upstream.fetchFn);

      expect(response.headers.getSetCookie()).toEqual([
        '__Secure-refresh_token=a; Path=/api/auth; HttpOnly; Secure',
        'other=b; Path=/; Secure',
      ]);
    });

    it('returns no body for a HEAD request', async () => {
      const upstream = fakeUpstream(() => new Response(null, { status: 200, headers: { 'content-length': '42' } }));

      const response = await proxyToApi(webRequest('/api/x', { method: 'HEAD' }), ENV, upstream.fetchFn);

      expect(response.status).toBe(200);
      expect(response.body).toBeNull();
    });

    it('does not add nosniff to an upstream response, which the API already secures', async () => {
      const upstream = fakeUpstream(() => new Response('ok', { headers: { 'content-type': 'text/plain' } }));

      const response = await proxyToApi(webRequest('/api/x'), ENV, upstream.fetchFn);

      expect(response.headers.get('x-content-type-options')).toBeNull();
    });

    it('does not leak the upstream error text in the 502 body', async () => {
      const fetchFn: ProxyFetch = () => Promise.reject(new TypeError('connect ECONNREFUSED internal-host:10000'));

      const response = await proxyToApi(webRequest('/api/x'), ENV, fetchFn);

      const text = await response.text();
      expect(text).not.toContain('internal-host');
      expect(text).not.toContain('ECONNREFUSED');
      expect(response.headers.get('cache-control')).toBe('no-store');
    });

    it('does not leak the configured secret or origin in the 503 body', async () => {
      const upstream = fakeUpstream();
      const env: ApiProxyEnv = { API_ORIGIN: 'http://internal.example.test', EDGE_PROXY_SECRET: SECRET };

      const response = await proxyToApi(webRequest('/api/x'), env, upstream.fetchFn);

      const text = await response.text();
      expect(text).not.toContain('internal.example.test');
      expect(text).not.toContain(SECRET);
    });

    it('answers 502 without details when the API cannot be reached', async () => {
      const fetchFn: ProxyFetch = () => Promise.reject(new TypeError('connect ECONNREFUSED internal-host:10000'));

      const response = await proxyToApi(webRequest('/api/x'), ENV, fetchFn);

      await expectErrorBody(response, 502, COMMON_ERROR_CODES.SERVICE_UNAVAILABLE);
    });
  });

  describe('configuration', () => {
    it.each<[string, ApiProxyEnv]>([
      ['no bindings', {}],
      ['a missing secret', { API_ORIGIN }],
      ['a short secret', { API_ORIGIN, EDGE_PROXY_SECRET: 'short' }],
      ['a secret that is not a string', { API_ORIGIN, EDGE_PROXY_SECRET: 42 }],
      ['a missing origin', { EDGE_PROXY_SECRET: SECRET }],
      ['an origin that is not a URL', { API_ORIGIN: 'not a url', EDGE_PROXY_SECRET: SECRET }],
      ['an http origin', { API_ORIGIN: 'http://api.example.test', EDGE_PROXY_SECRET: SECRET }],
      ['an origin with credentials', { API_ORIGIN: 'https://user:pass@api.example.test', EDGE_PROXY_SECRET: SECRET }],
      ['an origin with a path', { API_ORIGIN: 'https://api.example.test/api', EDGE_PROXY_SECRET: SECRET }],
      ['an origin with a query', { API_ORIGIN: 'https://api.example.test/?a=1', EDGE_PROXY_SECRET: SECRET }],
      ['an origin with an empty query', { API_ORIGIN: 'https://api.example.test/?', EDGE_PROXY_SECRET: SECRET }],
      ['an origin with a hash', { API_ORIGIN: 'https://api.example.test/#x', EDGE_PROXY_SECRET: SECRET }],
    ])('answers 503 without calling the API for %s', async (_case, env) => {
      const upstream = fakeUpstream();

      const response = await proxyToApi(webRequest('/api/x'), env, upstream.fetchFn);

      await expectErrorBody(response, 503, COMMON_ERROR_CODES.SERVICE_UNAVAILABLE);
      expect(upstream.requests).toHaveLength(0);
    });

    it('accepts an origin with a trailing slash and a port', async () => {
      const upstream = fakeUpstream();

      await proxyToApi(
        webRequest('/api/x'),
        { API_ORIGIN: 'https://api.example.test:8443/', EDGE_PROXY_SECRET: SECRET },
        upstream.fetchFn,
      );

      expect(onlyRequest(upstream).url).toBe('https://api.example.test:8443/api/x');
    });
  });
});

describe('isIpAddress', () => {
  it.each([
    '0.0.0.0',
    '203.0.113.7',
    '255.255.255.255',
    '::',
    '::1',
    '2001:db8::1',
    '2001:0db8:0000:0000:0000:ff00:0042:8329',
    'fe80::1:2:3:4:5:6',
    '::ffff:192.0.2.1',
    '64:ff9b::192.0.2.33',
  ])('accepts %s', (value) => {
    expect(isIpAddress(value)).toBe(true);
  });

  it.each([
    '',
    '256.0.0.1',
    '01.2.3.4',
    '1.2.3',
    '1.2.3.4.5',
    '1.2.3.4 ',
    '203.0.113.7, 198.51.100.1',
    ':::',
    '1::2::3',
    '2001:db8:0:0:0:0:0:0:1',
    '2001:db8:0:0:0:0:1',
    '12345::1',
    'fe80::1%eth0',
    '::ffff:192.0.2.256',
    '::1.2.3.4:5',
    'g::1',
    'localhost',
  ])('rejects %s', (value) => {
    expect(isIpAddress(value)).toBe(false);
  });
});
