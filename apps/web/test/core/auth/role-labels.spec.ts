import { describe, expect, it } from 'vitest';

import { organizationRoleLabel, platformRoleLabel, type RoleLabelResolver } from '../../../src/core/auth/role-labels';
import type { TranslationKey, TranslationParams } from '../../../src/core/i18n/types';

/** Echoes the key and params, so the test sees what would be translated. */
function fakeT(key: TranslationKey, params?: TranslationParams): string {
  return params === undefined ? key : `${key} ${JSON.stringify(params)}`;
}

const resolveCaptain: RoleLabelResolver = (role) => (role === 'captain' ? 'roles.board' : undefined);

describe('organizationRoleLabel', () => {
  it('translates the key the app resolver gives for a known role', () => {
    const label = organizationRoleLabel('captain', resolveCaptain, fakeT);

    expect(label).toBe('roles.board');
  });

  it('shows the generic text with the raw value for a role the app does not know', () => {
    const label = organizationRoleLabel('referee', resolveCaptain, fakeT);

    expect(label).toBe('auth.account.unknownRole {"role":"referee"}');
  });
});

describe('platformRoleLabel', () => {
  it('translates a platform role in core', () => {
    const label = platformRoleLabel('superAdmin', fakeT);

    expect(label).toBe('auth.account.platformRoleNames.superAdmin');
  });
});
