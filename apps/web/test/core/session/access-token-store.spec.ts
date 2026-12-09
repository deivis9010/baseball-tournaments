import { afterEach, describe, expect, it, vi } from 'vitest';

import { accessTokenStore, createAccessTokenStore } from '../../../src/core/session/access-token-store';

describe('createAccessTokenStore', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('starts without a token', () => {
    const store = createAccessTokenStore();

    const token = store.get();

    expect(token).toBeNull();
  });

  it('returns the token that was set', () => {
    const store = createAccessTokenStore();

    store.set('fake-access-token');

    expect(store.get()).toBe('fake-access-token');
  });

  it('forgets the token when cleared', () => {
    const store = createAccessTokenStore();
    store.set('fake-access-token');

    store.clear();

    expect(store.get()).toBeNull();
  });

  it('starts not expired', () => {
    const store = createAccessTokenStore();

    const expired = store.isExpired();

    expect(expired).toBe(false);
  });

  it('forgets the token and reports the first expiry only once', () => {
    const store = createAccessTokenStore();
    store.set('fake-access-token');

    const first = store.expire();
    const second = store.expire();

    expect([first, second]).toEqual([true, false]);
    expect(store.get()).toBeNull();
    expect(store.isExpired()).toBe(true);
  });

  it('leaves the expired state when a new token is set', () => {
    const store = createAccessTokenStore();
    store.expire();

    store.set('fake-access-token');

    expect(store.isExpired()).toBe(false);
    expect(store.expire()).toBe(true);
  });

  it('does not mark the session as expired when cleared', () => {
    const store = createAccessTokenStore();
    store.set('fake-access-token');

    store.clear();

    expect(store.isExpired()).toBe(false);
  });

  it('keeps the generation when a token is set', () => {
    const store = createAccessTokenStore();
    const before = store.generation();

    store.set('fake-access-token');
    store.set('fake-renewed-token');

    expect(store.generation()).toBe(before);
  });

  it('changes the generation when a new session starts, even without a logout first', () => {
    const store = createAccessTokenStore();
    store.set('fake-access-token');
    const before = store.generation();

    store.start('fake-login-token');

    expect(store.generation()).not.toBe(before);
    expect(store.get()).toBe('fake-login-token');
  });

  it('leaves the expired state when a new session starts', () => {
    const store = createAccessTokenStore();
    store.set('fake-access-token');
    store.expire();

    store.start('fake-login-token');

    expect(store.isExpired()).toBe(false);
  });

  it('changes the generation when cleared', () => {
    const store = createAccessTokenStore();
    store.set('fake-access-token');
    const before = store.generation();

    store.clear();

    expect(store.generation()).not.toBe(before);
  });

  it('changes the generation on every expiry, also when already expired', () => {
    const store = createAccessTokenStore();
    const before = store.generation();

    store.expire();
    const afterFirst = store.generation();
    store.expire();

    expect(afterFirst).not.toBe(before);
    expect(store.generation()).not.toBe(afterFirst);
  });

  it('keeps each store independent', () => {
    const first = createAccessTokenStore();
    const second = createAccessTokenStore();

    first.set('fake-access-token');

    expect(second.get()).toBeNull();
  });

  it('never writes the token to web storage or cookies', () => {
    const setItem = vi.spyOn(Storage.prototype, 'setItem');
    const cookieBefore = document.cookie;

    accessTokenStore.set('fake-access-token');
    accessTokenStore.clear();

    expect(setItem).not.toHaveBeenCalled();
    expect(document.cookie).toBe(cookieBefore);
  });
});
