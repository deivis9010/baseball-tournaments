/**
 * Actions the generic core records in the audit log. Names are `<area>.<event>` in camelCase
 * segments, so retention and later filters can work on the prefix (`auth.` is kept 365 days).
 */
export const CORE_AUDIT_ACTIONS = {
  AUTH_LOGIN_SUCCEEDED: 'auth.login.succeeded',
  AUTH_LOGIN_FAILED: 'auth.login.failed',
  AUTH_LOGIN_LOCKED: 'auth.login.locked',
  AUTH_LOGOUT: 'auth.logout',
  AUTH_REFRESH_REUSE_DETECTED: 'auth.refresh.reuseDetected',
  AUTH_PASSWORD_CHANGE_FAILED: 'auth.passwordChange.failed',
  AUTH_PASSWORD_RESET_FAILED: 'auth.passwordReset.failed',
  USER_CREATED: 'user.created',
  USER_ACTIVATED: 'user.activated',
  USER_DEACTIVATED: 'user.deactivated',
  USER_STATUS_CHANGE_FAILED: 'user.statusChange.failed',
  USER_PASSWORD_CHANGED: 'user.passwordChanged',
  USER_PASSWORD_RESET: 'user.passwordReset',
  USER_PASSWORD_SETUP_LINK_CREATED: 'user.passwordSetupLinkCreated',
  ORGANIZATION_CREATED: 'organization.created',
  ORGANIZATION_UPDATED: 'organization.updated',
  MEMBERSHIP_CREATED: 'membership.created',
  MEMBERSHIP_DELETED: 'membership.deleted',
} as const;

export type CoreAuditAction = (typeof CORE_AUDIT_ACTIONS)[keyof typeof CORE_AUDIT_ACTIONS];

declare const auditActionBrand: unique symbol;

/**
 * An action declared by a domain module through `defineAuditActions`. The brand means a plain
 * string literal does not type-check as an action, so a typo cannot reach the log; only the core
 * constants and the values returned by `defineAuditActions` can.
 */
export type DomainAuditAction = string & { readonly [auditActionBrand]: true };

/** Every action `AuditLogService.record` accepts. */
export type AuditAction = CoreAuditAction | DomainAuditAction;

/** Lowercase-led camelCase segments joined by dots, at least two (`game.approved`), at most 64 characters. */
const ACTION_PATTERN = /^(?=.{3,64}$)[a-z][A-Za-z0-9]*(\.[a-z][A-Za-z0-9]*)+$/;

/** First segments owned by the core: a domain action cannot use them (and so cannot inherit `auth.` retention). */
const CORE_NAMESPACES: ReadonlySet<string> = new Set(
  Object.values(CORE_AUDIT_ACTIONS).map((action) => namespaceOf(action)),
);

/** True when `action` has the shape of an action name (see `ACTION_PATTERN`). */
export function isAuditActionName(action: string): boolean {
  return ACTION_PATTERN.test(action);
}

const CORE_ACTION_SET: ReadonlySet<string> = new Set(Object.values(CORE_AUDIT_ACTIONS));

/**
 * True when `action` may be written: well formed, and either one of `CORE_AUDIT_ACTIONS` or outside
 * every core namespace. It catches at run time what the brand catches at compile time, for example
 * `'auth.custom' as DomainAuditAction`.
 */
export function isRecordableAuditAction(action: string): boolean {
  if (!isAuditActionName(action)) return false;
  return CORE_ACTION_SET.has(action) || !CORE_NAMESPACES.has(namespaceOf(action));
}

/**
 * Declares the actions of a domain module, for example
 * `defineAuditActions({ GAME_APPROVED: 'game.approved' })`. It checks each name at startup (module
 * load) and returns the same object typed as `DomainAuditAction`s.
 *
 * @throws Error when a name is malformed or uses a core namespace (`auth`, `user`, ...).
 */
export function defineAuditActions<const T extends Record<string, string>>(
  actions: T,
): { readonly [K in keyof T]: DomainAuditAction } {
  for (const action of Object.values(actions)) {
    if (!isAuditActionName(action)) throw new Error(`Malformed audit action name: ${action}`);
    if (CORE_NAMESPACES.has(namespaceOf(action))) {
      throw new Error(`Audit action uses a core namespace: ${action}`);
    }
  }
  // The checks above are what makes these strings actions; the brand only exists at compile time.
  return Object.freeze({ ...actions }) as unknown as { readonly [K in keyof T]: DomainAuditAction };
}

function namespaceOf(action: string): string {
  const dot = action.indexOf('.');
  return dot === -1 ? action : action.slice(0, dot);
}
