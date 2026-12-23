import { LEAGUE_ROLES, type MyTeamResponse } from '@baseball-tournaments/contracts/baseball';
import type { MeResponse } from '@baseball-tournaments/contracts/core';
import { useCallback } from 'react';

import { apiClient } from '../../app/session';
import { type LoadState, useLoad } from '../../core/http/use-load';
import { useSession } from '../../core/session/use-session';
import { useLeague } from './league-context';
import { fetchAllMyTeams } from './services/my-teams-api';

/** Whether the account holds a `manager` role in the league, the only one that has teams of its own. */
export function isManagerOf(me: MeResponse, leagueId: string): boolean {
  return me.memberships.some(
    ({ organizationId, role }) => organizationId === leagueId && role === LEAGUE_ROLES.MANAGER,
  );
}

export interface ManagedTeams {
  /** `false` for an account that manages no team here: nothing is requested and nothing is shown. */
  readonly isManager: boolean;
  readonly state: LoadState<readonly MyTeamResponse[]>;
  readonly retry: () => void;
}

const NONE: Promise<readonly MyTeamResponse[]> = Promise.resolve([]);

/**
 * The teams the signed-in account manages in the league of the current screen, read from the API
 * (`my-teams`) only when the account is a manager there. The API decides which teams they are; the
 * membership only decides whether to ask.
 */
export function useManagedTeams(): ManagedTeams {
  const { state: session } = useSession();
  const league = useLeague();
  const isManager = session.status === 'authenticated' && isManagerOf(session.me, league.id);
  const load = useCallback(
    (signal: AbortSignal) => (isManager ? fetchAllMyTeams(apiClient, league.id, signal) : NONE),
    [isManager, league.id],
  );
  const { state, retry } = useLoad(load);
  return { isManager, state, retry };
}
