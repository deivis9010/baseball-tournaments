import '../../../core/ui/list-page.css';
import '../../teams/teams.css';

import {
  BASEBALL_ERROR_CODES,
  TOURNAMENT_STATUSES,
  type TeamEntryResponse,
  type TeamResponse,
  type TournamentResponse,
} from '@baseball-tournaments/contracts/baseball';
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import Container from 'react-bootstrap/Container';
import { Link, useParams } from 'react-router';

import { apiClient } from '../../../app/session';
import { ApiError } from '../../../core/http/api-error';
import { fetchAllPages } from '../../../core/http/fetch-all-pages';
import { useLoad } from '../../../core/http/use-load';
import { useTranslation } from '../../../core/i18n/use-translation';
import { useSession } from '../../../core/session/use-session';
import { useDocumentTitle } from '../../../core/routing/use-document-title';
import { ActionButton } from '../../../core/ui/ActionButton';
import { ErrorAlert } from '../../../core/ui/ErrorAlert';
import { LoadingStatus } from '../../../core/ui/LoadingStatus';
import { Notice } from '../../../core/ui/Notice';
import { useLeague } from '../../leagues/league-context';
import { leaguePath } from '../../leagues/league-paths';
import { useCanManageLeague } from '../../leagues/use-can-manage-league';
import { canReadTeamRoster } from '../../rosters/roster-access';
import { rosterPath } from '../../rosters/roster-paths';
import { fetchTeamPage } from '../../teams/services/teams-api';
import { fetchTournament } from '../../tournaments/services/tournaments-api';
import { TOURNAMENT_ID_PARAM } from '../../tournaments/tournament-labels';
import { RegisterTeamForm } from '../components/RegisterTeamForm';
import { TeamEntryItem } from '../components/TeamEntryItem';
import { createTeamEntry, fetchAllTeamEntries } from '../services/team-entries-api';

/** What the page loads: the tournament, its entries and, for an account that may write, the active teams. */
interface TournamentTeams {
  readonly tournament: TournamentResponse;
  readonly entries: readonly TeamEntryResponse[];
  readonly activeTeams: readonly TeamResponse[];
}

/** The entries of the tournament and, for an account that may write, the active teams of the selector. */
async function loadLists(
  leagueId: string,
  tournamentId: string,
  canWrite: boolean,
  signal?: AbortSignal,
): Promise<Pick<TournamentTeams, 'entries' | 'activeTeams'>> {
  const [entries, activeTeams] = await Promise.all([
    fetchAllTeamEntries(apiClient, leagueId, tournamentId, signal),
    // Only a writer needs the teams of the selector.
    canWrite
      ? fetchAllPages((page, limit) => fetchTeamPage(apiClient, leagueId, { page, limit, filter: 'active' }, signal))
      : Promise.resolve([]),
  ]);
  return { entries, activeTeams };
}

function isEntryExists(error: unknown): boolean {
  return error instanceof ApiError && error.code === BASEBALL_ERROR_CODES.TEAM_ENTRY_EXISTS;
}

/**
 * The teams registered in one tournament (`/admin/leagues/:leagueId/tournaments/:tournamentId/teams`).
 * Everybody in the league sees the list, each team with its colors, sorted by name. An account that may
 * write registers an active team that is not in the tournament yet, while the tournament is a draft or
 * active; a finished or cancelled tournament shows the list with a notice instead.
 */
export function TournamentTeamsPage() {
  const { t } = useTranslation();
  const league = useLeague();
  const canWrite = useCanManageLeague();
  const tournamentId = useParams()[TOURNAMENT_ID_PARAM] ?? '';

  const load = useCallback(
    async (signal: AbortSignal): Promise<TournamentTeams> => {
      const [tournament, lists] = await Promise.all([
        fetchTournament(apiClient, league.id, tournamentId, signal),
        loadLists(league.id, tournamentId, canWrite, signal),
      ]);
      return { tournament, ...lists };
    },
    [league.id, tournamentId, canWrite],
  );
  const { state, retry } = useLoad(load);

  return (
    <Container>
      {state.status === 'loaded' ? (
        <TournamentTeamsView initial={state.data} canWrite={canWrite} />
      ) : (
        <>
          <PageHeader title={t('teamEntries.titleLoading')} />
          {state.status === 'loading' ? <LoadingStatus label={t('teamEntries.loading')} /> : null}
          {state.status === 'failed' ? (
            <>
              <ErrorAlert error={state.error} />
              <ActionButton icon="play" onClick={retry}>
                {t('teamEntries.retry')}
              </ActionButton>
            </>
          ) : null}
        </>
      )}
    </Container>
  );
}

interface PageHeaderProps {
  title: string;
  /** Id of a notice that describes the heading. */
  describedBy?: string;
  children?: ReactNode;
}

/** The link back to the tournaments, the heading band and the document title. */
function PageHeader({ title, describedBy, children }: PageHeaderProps) {
  const { t } = useTranslation();
  const league = useLeague();
  useDocumentTitle(title, t('app.name'));
  return (
    <>
      <Link to={leaguePath(league.id, 'tournaments')} className="d-inline-block mb-2 py-2">
        {t('teamEntries.back')}
      </Link>
      <header className="list-page-header mb-4">
        <h1 className="text-break" aria-describedby={describedBy}>
          {title}
        </h1>
        {children}
      </header>
    </>
  );
}

interface TournamentTeamsViewProps {
  initial: TournamentTeams;
  canWrite: boolean;
}

/**
 * The loaded tournament and its teams. A registration adds the answered entry to the list, so the team
 * leaves the selector at once, and is announced. When the API answers `TEAM_ENTRY_EXISTS` the list was
 * stale (the team was registered elsewhere, for example in another tab): the entries and the selector
 * are read again, so the team shows as registered and leaves the selector, and the form still shows why.
 */
function TournamentTeamsView({ initial, canWrite }: TournamentTeamsViewProps) {
  const { t, locale } = useTranslation();
  const league = useLeague();
  const { state: session } = useSession();
  const { tournament } = initial;
  const [entries, setEntries] = useState(initial.entries);
  const [activeTeams, setActiveTeams] = useState(initial.activeTeams);
  const [registering, setRegistering] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const doneRef = useRef<HTMLDivElement>(null);
  const noticeId = useId();
  const title = t('teamEntries.title', { name: tournament.name });

  useEffect(() => {
    if (done !== null) {
      doneRef.current?.focus();
    }
  }, [done]);

  const closed =
    tournament.status === TOURNAMENT_STATUSES.FINISHED || tournament.status === TOURNAMENT_STATUSES.CANCELLED;
  const canRegister = canWrite && !closed;
  const notice = closed
    ? t(
        tournament.status === TOURNAMENT_STATUSES.FINISHED
          ? 'teamEntries.closedFinished'
          : 'teamEntries.closedCancelled',
      )
    : undefined;

  const sorted = useMemo(
    () => [...entries].sort((a, b) => a.team.name.localeCompare(b.team.name, locale)),
    [entries, locale],
  );
  // Active teams not registered yet, in the API's order (by name).
  const available = useMemo(() => {
    const registered = new Set(entries.map(({ teamId }) => teamId));
    return activeTeams.filter(({ id }) => !registered.has(id));
  }, [entries, activeTeams]);

  async function handleRegister(team: TeamResponse) {
    let created: TeamEntryResponse;
    try {
      created = await createTeamEntry(apiClient, league.id, tournament.id, { teamId: team.id });
    } catch (error: unknown) {
      if (isEntryExists(error)) {
        await reloadLists();
      }
      throw error;
    }
    setEntries((current) => [...current, created]);
    setRegistering(false);
    setDone(created.team.name);
  }

  /** Reads the entries and the selector again; a failure keeps the current ones (the form shows the first error). */
  async function reloadLists() {
    try {
      const lists = await loadLists(league.id, tournament.id, canWrite);
      setEntries(lists.entries);
      setActiveTeams(lists.activeTeams);
    } catch {
      // Best effort: the registration error is what the user needs to read.
    }
  }

  return (
    <>
      <PageHeader title={title} describedBy={notice === undefined ? undefined : noticeId}>
        <p className="list-page-lead mb-0">{t('teamEntries.description')}</p>
        {canWrite ? null : <p className="text-body-secondary mt-2 mb-0">{t('teamEntries.readOnly')}</p>}
      </PageHeader>
      {notice === undefined ? null : (
        <Notice id={noticeId} variant="warning">
          {notice}
        </Notice>
      )}
      {/* Announces the registration; it receives the focus because the form that was used is gone. */}
      <div ref={doneRef} tabIndex={-1} role="status">
        {done === null || registering ? null : (
          <div className="alert alert-success">{t('teamEntries.done', { name: done })}</div>
        )}
      </div>
      {canRegister && registering ? (
        <RegisterTeamForm
          teams={available}
          onSubmit={handleRegister}
          onCancel={() => {
            setRegistering(false);
          }}
        />
      ) : null}
      {canRegister && !registering ? (
        <ActionButton
          icon="plus"
          className="w-100 mb-3"
          onClick={() => {
            setDone(null);
            setRegistering(true);
          }}
        >
          {t('teamEntries.register')}
        </ActionButton>
      ) : null}
      {sorted.length === 0 ? (
        <p className="list-empty">{canRegister ? t('teamEntries.emptyWriter') : t('teamEntries.empty')}</p>
      ) : (
        <ul className="list-group mb-3" aria-label={title}>
          {sorted.map((entry) => (
            <TeamEntryItem
              key={entry.id}
              entry={entry}
              rosterHref={
                session.status === 'authenticated' && canReadTeamRoster(session.me, league.id, entry.teamId)
                  ? rosterPath(league.id, tournament.id, entry.id)
                  : undefined
              }
            />
          ))}
        </ul>
      )}
    </>
  );
}
