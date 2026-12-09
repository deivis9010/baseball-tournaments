import type {
  AccessTokenResponse,
  ChangePasswordRequest,
  LoginRequest,
  MeResponse,
  PasswordResetRequest,
} from '@baseball-tournaments/contracts/core';
import { vi } from 'vitest';

import { type AccessTokenStore, createAccessTokenStore } from '../../src/core/session/access-token-store';
import { createPendingLogoutFlag, type PendingLogoutFlag } from '../../src/core/session/pending-logout';
import type { SessionChannel, SessionEvent } from '../../src/core/session/session-channel';
import { createSessionController, type SessionController } from '../../src/core/session/session-controller';
import { buildMe, fakeAccessToken } from '../builders/me-response';

/** In-memory stand-in for `BroadcastChannel`: a message posted by one channel reaches the others. */
export function createChannelHub(): { open: () => SessionChannel } {
  const listeners = new Set<{ owner: object; listener: (event: SessionEvent) => void }>();
  return {
    open: () => {
      const owner = {};
      return {
        post: (event) => {
          for (const entry of listeners) {
            if (entry.owner !== owner) {
              entry.listener(event);
            }
          }
        },
        subscribe: (listener) => {
          const entry = { owner, listener };
          listeners.add(entry);
          return () => {
            listeners.delete(entry);
          };
        },
        close: () => {
          for (const entry of listeners) {
            if (entry.owner === owner) {
              listeners.delete(entry);
            }
          }
        },
      };
    },
  };
}

export interface FakeSessionOptions {
  /** Account the API knows through the refresh cookie at boot; `null` means no session. */
  me?: MeResponse | null;
  /** Account `login` signs in. Defaults to `me` or a built one. */
  signInAs?: MeResponse;
  refresh?: () => Promise<string | null>;
  login?: (credentials: LoginRequest) => Promise<AccessTokenResponse>;
  logout?: () => Promise<void>;
  /**
   * `PUT /me/password`. Defaults to a success that returns a new token of the signed-in account, whose
   * `GET /me` then has `mustChangePassword: false`.
   */
  changePassword?: (body: ChangePasswordRequest) => Promise<AccessTokenResponse>;
  /** `POST /auth/password-reset`. Defaults to a success. */
  resetPassword?: (body: PasswordResetRequest) => Promise<void>;
  openChannel?: () => SessionChannel | undefined;
  /** Defaults to an in-memory flag, so tests never share `localStorage`. */
  pendingLogout?: PendingLogoutFlag;
}

export interface FakeSession {
  controller: SessionController;
  tokenStore: AccessTokenStore;
  pendingLogout: PendingLogoutFlag;
  refresh: ReturnType<typeof vi.fn<() => Promise<string | null>>>;
  login: ReturnType<typeof vi.fn<(credentials: LoginRequest) => Promise<AccessTokenResponse>>>;
  logout: ReturnType<typeof vi.fn<() => Promise<void>>>;
  changePassword: ReturnType<typeof vi.fn<(body: ChangePasswordRequest) => Promise<AccessTokenResponse>>>;
  resetPassword: ReturnType<typeof vi.fn<(body: PasswordResetRequest) => Promise<void>>>;
}

/**
 * A session controller over fakes: no network. `GET /me` returns the account of the current token,
 * so a refresh, a sign in and a cross-tab switch all load the right account.
 */
export function createFakeSession({
  me = null,
  signInAs,
  refresh,
  login,
  logout,
  changePassword,
  resetPassword,
  openChannel = () => undefined,
  pendingLogout = createPendingLogoutFlag(null),
}: FakeSessionOptions = {}): FakeSession {
  const tokenStore = createAccessTokenStore();
  const accounts = new Map<string, MeResponse>();
  const register = (account: MeResponse): string => {
    const token = fakeAccessToken(account.id);
    accounts.set(token, account);
    return token;
  };
  const bootToken = me === null ? null : register(me);
  const signInAccount = signInAs ?? me ?? buildMe();
  const loginMock = vi.fn<(credentials: LoginRequest) => Promise<AccessTokenResponse>>(
    login ?? (() => Promise.resolve({ accessToken: register(signInAccount), expiresIn: 900 })),
  );
  const logoutMock = vi.fn<() => Promise<void>>(logout ?? (() => Promise.resolve()));
  const refreshMock = vi.fn<() => Promise<string | null>>(refresh ?? (() => Promise.resolve(bootToken)));
  // A distinct token per change, like a new token version, for the account of the current token.
  let changes = 0;
  const changePasswordMock = vi.fn<(body: ChangePasswordRequest) => Promise<AccessTokenResponse>>(
    changePassword ??
      (() => {
        const account = accounts.get(tokenStore.get() ?? '');
        if (account === undefined) {
          return Promise.reject(new Error('No account for this token.'));
        }
        changes++;
        const token = `${fakeAccessToken(account.id)}${'x'.repeat(changes)}`;
        accounts.set(token, { ...account, mustChangePassword: false });
        return Promise.resolve({ accessToken: token, expiresIn: 900 });
      }),
  );
  const resetPasswordMock = vi.fn<(body: PasswordResetRequest) => Promise<void>>(
    resetPassword ?? (() => Promise.resolve()),
  );
  const controller = createSessionController({
    authApi: { login: loginMock, logout: logoutMock, resetPassword: resetPasswordMock },
    changePassword: changePasswordMock,
    refreshSession: refreshMock,
    loadMe: () => {
      const account = accounts.get(tokenStore.get() ?? '');
      return account === undefined ? Promise.reject(new Error('No account for this token.')) : Promise.resolve(account);
    },
    tokenStore,
    openChannel,
    pendingLogout,
  });
  return {
    controller,
    tokenStore,
    pendingLogout,
    refresh: refreshMock,
    login: loginMock,
    logout: logoutMock,
    changePassword: changePasswordMock,
    resetPassword: resetPasswordMock,
  };
}
