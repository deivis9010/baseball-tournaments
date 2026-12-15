import './auth-page.css';

import type { MeMembership } from '@baseball-tournaments/contracts/core';
import { useEffect, useId, useState } from 'react';
import Button from 'react-bootstrap/Button';
import Container from 'react-bootstrap/Container';
import { Link, useLocation, useNavigate } from 'react-router';

import type { TranslationKey } from '../../i18n/types';
import { useTranslation } from '../../i18n/use-translation';
import { useDocumentTitle } from '../../routing/use-document-title';
import { useSession } from '../../session/use-session';
import { Notice } from '../../ui/Notice';
import { isPasswordChangedState } from '../navigation-state';
import { organizationRoleLabel, platformRoleLabel, type RoleLabelResolver } from '../role-labels';

export interface MyAccountPageProps {
  /** Translation key of the app name, used in the tab title. */
  appNameKey: TranslationKey;
  /** Path of the password change page. */
  changePasswordPath: string;
  /** Names the organization roles. The app supplies it: core does not know the domain roles. */
  roleLabel: RoleLabelResolver;
}

interface OrganizationRoles {
  readonly name: string;
  readonly roles: string[];
}

/** Memberships grouped by organization id, with the organization's name, in the order the API returned them. */
function groupByOrganization(memberships: readonly MeMembership[]): Map<string, OrganizationRoles> {
  const groups = new Map<string, OrganizationRoles>();
  for (const { organizationId, organizationName, role } of memberships) {
    const group = groups.get(organizationId) ?? { name: organizationName, roles: [] };
    if (!group.roles.includes(role)) {
      group.roles.push(role);
    }
    groups.set(organizationId, group);
  }
  return groups;
}

/**
 * "My account": the signed-in account as `GET /api/me` returned it (email, name, platform roles and
 * roles per organization), a link to change the password and a sign out button. After a password
 * change it says so; the notice describes the heading, which receives the focus after the navigation,
 * so screen readers announce it once (no live region as well, which could announce it twice). The
 * notice is read from the router state once and then removed from the history entry, so a reload or a
 * back/forward to this entry does not show it again. It only shows data: the API authorizes every
 * request.
 */
export function MyAccountPage({ appNameKey, changePasswordPath, roleLabel }: MyAccountPageProps) {
  const { t } = useTranslation();
  const { state, signOut } = useSession();
  const location = useLocation();
  const navigate = useNavigate();
  const noticeId = useId();
  useDocumentTitle(t('auth.account.title'), t(appNameKey));

  // Kept in component state: the effect below clears the history entry, but the notice stays shown.
  const [passwordChanged] = useState(() => isPasswordChangedState(location.state));
  const stateHasNotice = isPasswordChangedState(location.state);
  const { pathname, search, hash } = location;
  useEffect(() => {
    if (stateHasNotice) {
      // A replace navigation without state: the router keeps its own keys in the history entry.
      void navigate({ pathname, search, hash }, { replace: true, state: null });
    }
  }, [stateHasNotice, pathname, search, hash, navigate]);

  if (state.status !== 'authenticated') {
    // The route guard only renders this page with a session; this covers the instant it ends.
    return null;
  }

  const { me } = state;
  const organizations = [...groupByOrganization(me.memberships)];

  return (
    <Container className="auth-page">
      <h1 aria-describedby={passwordChanged ? noticeId : undefined}>{t('auth.account.title')}</h1>
      {passwordChanged ? (
        <Notice id={noticeId} variant="success">
          {t('auth.account.passwordChanged')}
        </Notice>
      ) : null}
      <dl>
        <dt>{t('auth.account.email')}</dt>
        <dd className="text-break">{me.email}</dd>
        <dt>{t('auth.account.name')}</dt>
        <dd>{me.displayName ?? t('auth.account.noName')}</dd>
      </dl>
      {me.platformRoles.length > 0 ? (
        <section>
          <h2 className="h4">{t('auth.account.platformRoles')}</h2>
          <ul>
            {me.platformRoles.map((role) => (
              <li key={role}>{platformRoleLabel(role, t)}</li>
            ))}
          </ul>
        </section>
      ) : null}
      <section>
        <h2 className="h4">{t('auth.account.organizations')}</h2>
        {organizations.length === 0 ? (
          <p>{t('auth.account.noOrganizations')}</p>
        ) : (
          organizations.map(([organizationId, { name, roles }]) => (
            <section key={organizationId}>
              <h3 className="h6 text-break">{name}</h3>
              <ul>
                {roles.map((role) => (
                  <li key={role}>{organizationRoleLabel(role, roleLabel, t)}</li>
                ))}
              </ul>
            </section>
          ))
        )}
      </section>
      <div className="d-flex flex-column gap-2 mt-3">
        <Link to={changePasswordPath} className="btn btn-primary btn-lg">
          {t('auth.account.changePassword')}
        </Link>
        <Button size="lg" variant="outline-primary" onClick={() => void signOut()}>
          {t('session.signOut')}
        </Button>
      </div>
    </Container>
  );
}
