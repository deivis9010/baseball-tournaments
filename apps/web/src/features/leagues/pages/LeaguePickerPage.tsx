import { type MeMembership, ORGANIZATION_STATUSES, PLATFORM_ROLES } from '@baseball-tournaments/contracts/core';
import { type ReactNode, useCallback } from 'react';
import Container from 'react-bootstrap/Container';
import { Navigate } from 'react-router';

import { apiClient } from '../../../app/session';
import { useLoad } from '../../../core/http/use-load';
import { useTranslation } from '../../../core/i18n/use-translation';
import { useDocumentTitle } from '../../../core/routing/use-document-title';
import { useSession } from '../../../core/session/use-session';
import { ErrorAlert } from '../../../core/ui/ErrorAlert';
import { LoadingStatus } from '../../../core/ui/LoadingStatus';
import { type LeagueLink, LeagueLinkList } from '../components/LeagueLinkList';
import { leaguePath } from '../league-paths';
import { fetchAllOrganizations } from '../../../core/organizations/services/organizations-api';
import { ActionButton } from '../../../core/ui/ActionButton';

/** The leagues of the account's memberships, once each (an account may hold several roles in one). */
function leaguesOfMemberships(memberships: readonly MeMembership[]): LeagueLink[] {
  const leagues = new Map<string, LeagueLink>();
  for (const { organizationId, organizationName } of memberships) {
    if (!leagues.has(organizationId)) {
      leagues.set(organizationId, { id: organizationId, name: organizationName });
    }
  }
  return [...leagues.values()];
}

/** Heading and description of the picker, around its list (or its loading and error states). */
function PickerFrame({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  useDocumentTitle(t('leagues.picker.title'), t('app.name'));

  return (
    <Container>
      <h1>{t('leagues.picker.title')}</h1>
      <p>{t('leagues.picker.description')}</p>
      {children}
    </Container>
  );
}

/**
 * A super admin may open every organization: the list comes from `GET /api/organizations`. The
 * platform links (`superAdminLinks`) go above it.
 */
function AllLeaguesPicker({ superAdminLinks }: { superAdminLinks: ReactNode }) {
  const { t } = useTranslation();
  const load = useCallback(
    async (signal: AbortSignal): Promise<LeagueLink[]> =>
      (await fetchAllOrganizations(apiClient, signal)).map(({ id, name, status }) => ({
        id,
        name,
        inactive: status === ORGANIZATION_STATUSES.INACTIVE,
      })),
    [],
  );
  const { state, retry } = useLoad(load);

  return (
    <PickerFrame>
      {superAdminLinks}
      {state.status === 'loading' ? <LoadingStatus label={t('leagues.picker.loading')} /> : null}
      {state.status === 'failed' ? (
        <>
          <ErrorAlert error={state.error} />
          <ActionButton icon="refresh" onClick={retry}>
            {t('leagues.picker.retry')}
          </ActionButton>
        </>
      ) : null}
      {state.status === 'loaded' ? <LeagueLinkList leagues={state.data} /> : null}
    </PickerFrame>
  );
}

export interface LeaguePickerPageProps {
  /**
   * Links to the platform administration (the accounts), shown only to a super admin above the league
   * list. The app passes them, so this feature does not know those screens.
   */
  superAdminLinks?: ReactNode;
}

/**
 * Administration home (`/admin`). An account with exactly one league goes straight to it; with
 * several, it picks one from its memberships (no request: `GET /api/me` already names them). A super
 * admin always gets the picker, with every organization and the platform links. It only decides what
 * the web shows.
 */
export function LeaguePickerPage({ superAdminLinks = null }: LeaguePickerPageProps) {
  const { state } = useSession();

  if (state.status !== 'authenticated') {
    // The route guard only renders this page with a session; this covers the instant it ends.
    return null;
  }

  const { me } = state;
  if (me.platformRoles.includes(PLATFORM_ROLES.SUPER_ADMIN)) {
    return <AllLeaguesPicker superAdminLinks={superAdminLinks} />;
  }

  const leagues = leaguesOfMemberships(me.memberships);
  const [onlyLeague] = leagues;
  if (leagues.length === 1 && onlyLeague !== undefined) {
    return <Navigate to={leaguePath(onlyLeague.id)} replace />;
  }

  return (
    <PickerFrame>
      <LeagueLinkList leagues={leagues} />
    </PickerFrame>
  );
}
