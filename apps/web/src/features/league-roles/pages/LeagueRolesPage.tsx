import '../../../core/ui/list-page.css';

import { LEAGUE_ROLES } from '@baseball-tournaments/contracts/baseball';
import type { MembershipWithAccountResponse } from '@baseball-tournaments/contracts/core';
import { useCallback, useId } from 'react';
import Container from 'react-bootstrap/Container';
import { Link } from 'react-router';

import { apiClient } from '../../../app/session';
import { useLoad } from '../../../core/http/use-load';
import type { TranslationKey } from '../../../core/i18n/types';
import { useTranslation } from '../../../core/i18n/use-translation';
import { useDocumentTitle } from '../../../core/routing/use-document-title';
import { ActionButton } from '../../../core/ui/ActionButton';
import { ErrorAlert } from '../../../core/ui/ErrorAlert';
import { LoadingStatus } from '../../../core/ui/LoadingStatus';
import { useLeague } from '../../leagues/league-context';
import { leaguePath } from '../../leagues/league-paths';
import { LeagueRoleItem } from '../components/LeagueRoleItem';
import { fetchAllLeagueMembers } from '../services/league-roles-api';

/** The roles this screen lists, in order. Managers are assigned on each team, not here. */
const SHOWN_ROLES = [LEAGUE_ROLES.BOARD, LEAGUE_ROLES.SCORER] as const;

type ShownRole = (typeof SHOWN_ROLES)[number];

const GROUP_TEXTS: Readonly<Record<ShownRole, { heading: TranslationKey; empty: TranslationKey }>> = {
  [LEAGUE_ROLES.BOARD]: { heading: 'leagueRoles.groups.board', empty: 'leagueRoles.empty.board' },
  [LEAGUE_ROLES.SCORER]: { heading: 'leagueRoles.groups.scorer', empty: 'leagueRoles.empty.scorer' },
};

/**
 * The board and the scorers of one league (`/admin/leagues/:leagueId/roles`), each group with its own
 * heading and empty state. Super admin only: the route sits under `RequireSuperAdmin` and the API checks
 * it again, because the list carries the emails of the accounts. Managers are not listed; the page
 * links to the teams, where they are assigned.
 */
export function LeagueRolesPage() {
  const { t } = useTranslation();
  const league = useLeague();
  const title = t('leagueRoles.title');
  useDocumentTitle(title, t('app.name'));

  const load = useCallback((signal: AbortSignal) => fetchAllLeagueMembers(apiClient, league.id, signal), [league.id]);
  const { state, retry } = useLoad(load);

  return (
    <Container>
      <Link to={leaguePath(league.id)} className="d-inline-block mb-2 py-2">
        {t('leagueRoles.back')}
      </Link>
      <header className="list-page-header mb-4">
        <h1 className="text-break">{title}</h1>
        <p className="list-page-lead mb-0">{t('leagueRoles.description')}</p>
      </header>
      <p>
        {t('leagueRoles.managers')}{' '}
        <Link to={leaguePath(league.id, 'teams')} className="d-inline-block py-2">
          {t('leagueRoles.managersLink')}
        </Link>
      </p>
      {state.status === 'loading' ? <LoadingStatus label={t('leagueRoles.loading')} /> : null}
      {state.status === 'failed' ? (
        <>
          <ErrorAlert error={state.error} />
          <ActionButton icon="play" onClick={retry}>
            {t('leagueRoles.retry')}
          </ActionButton>
        </>
      ) : null}
      {state.status === 'loaded'
        ? SHOWN_ROLES.map((role) => (
            <RoleGroup key={role} role={role} members={state.data.filter((member) => member.role === role)} />
          ))
        : null}
    </Container>
  );
}

interface RoleGroupProps {
  role: ShownRole;
  members: readonly MembershipWithAccountResponse[];
}

/** One role of the league: its heading and its members, or a sentence when it has none. */
function RoleGroup({ role, members }: RoleGroupProps) {
  const { t } = useTranslation();
  const headingId = useId();
  const texts = GROUP_TEXTS[role];

  return (
    <section aria-labelledby={headingId} className="mb-4">
      <h2 id={headingId} className="h3">
        {t(texts.heading)}
      </h2>
      {members.length === 0 ? (
        <p className="list-empty">{t(texts.empty)}</p>
      ) : (
        <ul className="list-group" aria-labelledby={headingId}>
          {members.map((member) => (
            <LeagueRoleItem key={member.id} member={member} />
          ))}
        </ul>
      )}
    </section>
  );
}
