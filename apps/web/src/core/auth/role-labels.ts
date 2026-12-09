import type { PlatformRole } from '@baseball-tournaments/contracts/core';

import type { TranslateFunction, TranslationKey } from '../i18n/types';

/**
 * Gives the translation key of the name of an organization role, or `undefined` when the role is not
 * one the app knows. The app supplies it (for example from its league roles), because organization
 * roles belong to the domain and core must not know them.
 */
export type RoleLabelResolver = (role: string) => TranslationKey | undefined;

/**
 * Name of an organization role: the app's text for it, or a generic text that still shows the raw
 * value, so an account never sees a role silently disappear. The value is rendered as plain text.
 */
export function organizationRoleLabel(role: string, resolve: RoleLabelResolver, t: TranslateFunction): string {
  const key = resolve(role);
  return key === undefined ? t('auth.account.unknownRole', { role }) : t(key);
}

/** Name of a platform role. Platform roles are generic, so core translates them itself. */
export function platformRoleLabel(role: PlatformRole, t: TranslateFunction): string {
  return t(`auth.account.platformRoleNames.${role}`);
}
