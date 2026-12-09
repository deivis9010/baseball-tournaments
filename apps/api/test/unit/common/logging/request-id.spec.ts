import { describe, expect, it } from '@jest/globals';
import type { IncomingHttpHeaders } from 'node:http';
import {
  genReqId,
  type HeaderSetter,
  isSafeRequestId,
  resolveRequestId,
} from '../../../../src/common/logging/request-id';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function buildResponse(): HeaderSetter & { readonly headers: Map<string, string> } {
  const headers = new Map<string, string>();
  return {
    headers,
    setHeader(name: string, value: string): void {
      headers.set(name, value);
    },
  };
}

describe('resolveRequestId', () => {
  it('keeps a valid incoming id', () => {
    const id = resolveRequestId({ 'x-request-id': 'fake-Request-0123' });

    expect(id).toBe('fake-Request-0123');
  });

  it('keeps an incoming id of exactly 64 characters', () => {
    const id = resolveRequestId({ 'x-request-id': 'a'.repeat(64) });

    expect(id).toBe('a'.repeat(64));
  });

  it.each([
    ['a new line', 'abc\ninjected'],
    ['65 characters', 'a'.repeat(65)],
    ['markup', '<script>'],
    ['spaces', 'fake id'],
    ['an empty value', ''],
  ])('replaces an incoming id with %s by a UUID', (_case, value) => {
    const id = resolveRequestId({ 'x-request-id': value });

    expect(id).toMatch(UUID_PATTERN);
  });

  it('uses the first value of a repeated header when it is valid', () => {
    const headers = { 'x-request-id': ['fake-first', 'fake-second'] } as unknown as IncomingHttpHeaders;

    const id = resolveRequestId(headers);

    expect(id).toBe('fake-first');
  });

  it('generates a UUID when the first value of a repeated header is invalid', () => {
    const headers = { 'x-request-id': ['<script>', 'fake-second'] } as unknown as IncomingHttpHeaders;

    const id = resolveRequestId(headers);

    expect(id).toMatch(UUID_PATTERN);
  });

  it('generates a UUID when the header is missing', () => {
    const id = resolveRequestId({});

    expect(id).toMatch(UUID_PATTERN);
  });

  it('generates a different id for each request without header', () => {
    const first = resolveRequestId({});

    const second = resolveRequestId({});

    expect(first).not.toBe(second);
  });
});

describe('isSafeRequestId', () => {
  it('accepts every id the app generates, so audit entries can carry it', () => {
    const generated = resolveRequestId({});

    const safe = isSafeRequestId(generated);

    expect(safe).toBe(true);
  });

  it.each([
    ['a new line', 'abc\ninjected'],
    ['65 characters', 'a'.repeat(65)],
    ['an email', 'fake@example.test'],
    ['an empty value', ''],
  ])('rejects an id with %s', (_case, value) => {
    const safe = isSafeRequestId(value);

    expect(safe).toBe(false);
  });
});

describe('genReqId', () => {
  it('sets the final id in the x-request-id response header', () => {
    const response = buildResponse();

    const id = genReqId({ headers: { 'x-request-id': '<script>' } }, response);

    expect(id).toMatch(UUID_PATTERN);
    expect(response.headers.get('x-request-id')).toBe(id);
  });
});
