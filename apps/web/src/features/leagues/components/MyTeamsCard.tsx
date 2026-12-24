import '../../teams/teams.css';

import type { MyTeamResponse } from '@baseball-tournaments/contracts/baseball';
import { useId } from 'react';
import Badge from 'react-bootstrap/Badge';
import { Link } from 'react-router';

import { useTranslation } from '../../../core/i18n/use-translation';
import { ActionButton } from '../../../core/ui/ActionButton';
import { ErrorAlert } from '../../../core/ui/ErrorAlert';
import { LoadingStatus } from '../../../core/ui/LoadingStatus';
import { ColorSwatch } from '../../teams/components/ColorSwatch';
import { hexColorOf } from '../../teams/team-form';
import { rosterPath } from '../../rosters/roster-paths';
import { TOURNAMENT_STATUS_TEXTS, tournamentTeamsPath } from '../../tournaments/tournament-labels';
import { useLeague } from '../league-context';
import { useManagedTeams } from '../use-managed-teams';

/**
 * "My team" on the league home, only for an account that manages a team in the league: each team with
 * its colors and the draft or active tournaments it is registered in, each one a link to the
 * tournament's teams, and a link to the team's roster there. Board members, scorers and super admins without a manager role see nothing.
 */
export function MyTeamsCard() {
  const { t } = useTranslation();
  const { isManager, state, retry } = useManagedTeams();
  const headingId = useId();

  if (!isManager) {
    return null;
  }

  return (
    <section aria-labelledby={headingId} className="mb-4">
      <h2 id={headingId} className="h3">
        {t('leagues.myTeams.title')}
      </h2>
      {state.status === 'loading' ? <LoadingStatus label={t('leagues.myTeams.loading')} /> : null}
      {state.status === 'failed' ? (
        <>
          <ErrorAlert error={state.error} />
          <ActionButton icon="play" onClick={retry}>
            {t('leagues.myTeams.retry')}
          </ActionButton>
        </>
      ) : null}
      {state.status === 'loaded' && state.data.length === 0 ? (
        <p className="list-empty">{t('leagues.myTeams.empty')}</p>
      ) : null}
      {state.status === 'loaded' && state.data.length > 0 ? (
        <ul className="list-group" aria-labelledby={headingId}>
          {state.data.map((team) => (
            <MyTeamItem key={team.id} team={team} />
          ))}
        </ul>
      ) : null}
    </section>
  );
}

function MyTeamItem({ team }: { team: MyTeamResponse }) {
  const { t } = useTranslation();
  const league = useLeague();
  const primaryHex = hexColorOf(team.colors.primary);

  return (
    <li className="list-group-item team-item py-3" style={primaryHex ? { borderLeftColor: primaryHex } : undefined}>
      <div className="d-flex flex-wrap align-items-center gap-2">
        <ColorSwatch color={team.colors.primary} labelKey="teams.primaryColor" />
        <ColorSwatch color={team.colors.secondary} labelKey="teams.secondaryColor" />
        <span className="fw-semibold text-break team-item-name">{team.name}</span>
        {/* The space keeps the text readable ("Leones Inactivo"); flex hides it. */}{' '}
        {team.active ? null : <Badge bg="secondary">{t('teams.inactive')}</Badge>}
      </div>
      {team.tournaments.length === 0 ? (
        <p className="mb-0 mt-2 text-body-secondary">{t('leagues.myTeams.noTournaments')}</p>
      ) : (
        <ul className="list-unstyled mb-0 mt-2" aria-label={t('leagues.myTeams.tournaments', { name: team.name })}>
          {team.tournaments.map((tournament) => (
            <li key={tournament.teamEntryId} className="py-1">
              <Link to={tournamentTeamsPath(league.id, tournament.tournamentId)} className="d-inline-block py-2">
                {tournament.name}
              </Link>{' '}
              <Badge bg="light" text="dark" className="border">
                {t(TOURNAMENT_STATUS_TEXTS[tournament.status])}
              </Badge>{' '}
              <Link
                to={rosterPath(league.id, tournament.tournamentId, tournament.teamEntryId)}
                className="d-inline-block py-2 ms-2"
              >
                {t('leagues.myTeams.roster')}
                <span className="visually-hidden"> {tournament.name}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}
