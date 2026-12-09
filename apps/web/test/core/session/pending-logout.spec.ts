import { afterEach, describe, expect, it, vi } from 'vitest';

import { createPendingLogoutFlag, PENDING_LOGOUT_STORAGE_KEY } from '../../../src/core/session/pending-logout';

function throwingStorage(): Storage {
  const fail = () => {
    throw new Error('Storage disabled.');
  };
  return {
    length: 0,
    clear: fail,
    getItem: fail,
    key: fail,
    removeItem: fail,
    setItem: fail,
  };
}

describe('createPendingLogoutFlag', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    window.localStorage.clear();
  });

  it('is not set at first', () => {
    const flag = createPendingLogoutFlag();

    const set = flag.isSet();

    expect(set).toBe(false);
  });

  it('stores only a marker in localStorage, so it survives a reload and reaches a new tab', () => {
    createPendingLogoutFlag().set();

    const afterReload = createPendingLogoutFlag();

    expect(window.localStorage.getItem(PENDING_LOGOUT_STORAGE_KEY)).toBe('1');
    expect(afterReload.isSet()).toBe(true);
  });

  it('never uses sessionStorage', () => {
    createPendingLogoutFlag().set();

    expect(window.sessionStorage.getItem(PENDING_LOGOUT_STORAGE_KEY)).toBeNull();
  });

  it('is cleared', () => {
    const flag = createPendingLogoutFlag();
    flag.set();

    flag.clear();

    expect(flag.isSet()).toBe(false);
    expect(window.localStorage.getItem(PENDING_LOGOUT_STORAGE_KEY)).toBeNull();
  });

  it('keeps the flag in memory when the storage throws', () => {
    const flag = createPendingLogoutFlag(throwingStorage());

    flag.set();
    const setValue = flag.isSet();
    flag.clear();

    expect(setValue).toBe(true);
    expect(flag.isSet()).toBe(false);
  });

  it('works in memory when localStorage cannot be reached', () => {
    vi.spyOn(window, 'localStorage', 'get').mockImplementation(() => {
      throw new Error('Blocked.');
    });
    const flag = createPendingLogoutFlag();

    flag.set();

    expect(flag.isSet()).toBe(true);
  });
});
