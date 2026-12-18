import { PLATFORM_ROLES } from '@baseball-tournaments/contracts/core';
import { useCallback } from 'react';
import Container from 'react-bootstrap/Container';
import { Outlet } from 'react-router';

import { apiClient } from '../../../app/session';
import { useLoad } from '../../../core/http/use-load';
import { useTranslation } from '../../../core/i18n/use-translation';
import { useSession } from '../../../core/session/use-session';
import { LoadingStatus } from '../../../core/ui/LoadingStatus';
import { LeagueUnavailable } from '../components/LeagueUnavailable';
import { type League, LeagueContext } from '../league-context';
import { checkLeagueAccess, findOrganization } from '../services/leagues-api';
import { useLeagueId } from '../use-league-id';

interface RemoteLeagueProps {
  leagueId: string;
  isSuperAdmin: boolean;
}

/**
 * A league that is not among the account's memberships: the API decides. A super admin gets the name
 * from the organization list (404 when it is not there); anyone else gets the API's answer to a league
 * read, normally `403 FORBIDDEN`.
 */
function RemoteLeague({ leagueId, isSuperAdmin }: RemoteLeagueProps) {
  const { t } = useTranslation();
  const load = useCallback(
    async (signal: AbortSignal): Promise<League> => {
      if (isSuperAdmin) {
        const { name } = await findOrganization(apiClient, leagueId, signal);
        return { id: leagueId, name };
      }
      await checkLeagueAccess(apiClient, leagueId, signal);
      return { id: leagueId };
    },
    [leagueId, isSuperAdmin],
  );
  const { state, retry } = useLoad(load);

  switch (state.status) {
    case 'loading':
      return (
        <Container>
          <LoadingStatus label={t('leagues.home.loading')} />
        </Container>
      );
    case 'failed':
      return <LeagueUnavailable error={state.error} onRetry={retry} />;
    case 'loaded':
      return (
        <LeagueContext value={state.data}>
          <Outlet />
        </LeagueContext>
      );
  }
}

/**
 * Parent of every league screen (`/admin/leagues/:leagueId/*`). A league of the account's memberships
 * opens at once, named as `GET /api/me` names it; any other id is checked with the API first, and its
 * error (403, 404, 400) is shown instead of the screens. The API still authorizes every request.
 */
export function LeagueRoute() {
  const leagueId = useLeagueId();
  const { state } = useSession();

  if (state.status !== 'authenticated') {
    // The route guard only renders this route with a session; this covers the instant it ends.
    return null;
  }

  const { me } = state;
  const membership = me.memberships.find(({ organizationId }) => organizationId === leagueId);
  if (membership !== undefined) {
    return (
      <LeagueContext value={{ id: leagueId, name: membership.organizationName }}>
        <Outlet />
      </LeagueContext>
    );
  }

  return (
    <RemoteLeague
      key={leagueId}
      leagueId={leagueId}
      isSuperAdmin={me.platformRoles.includes(PLATFORM_ROLES.SUPER_ADMIN)}
    />
  );
}
