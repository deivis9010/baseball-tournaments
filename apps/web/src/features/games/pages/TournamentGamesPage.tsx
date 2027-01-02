import '../../../core/ui/list-page.css';
import '../games.css';

import {
  type GameConflictDetails,
  type GameResponse,
  type GameVenue,
  type ScorerResponse,
  TOURNAMENT_STATUSES,
  type TeamEntryResponse,
  type TournamentResponse,
  type UmpireResponse,
  type VenueResponse,
} from '@baseball-tournaments/contracts/baseball';
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import Container from 'react-bootstrap/Container';
import { Link, useLocation, useParams } from 'react-router';

import { apiClient } from '../../../app/session';
import { useSession } from '../../../core/session/use-session';
import { formatCalendarDate } from '../../../core/dates/calendar-date';
import { fetchAllPages } from '../../../core/http/fetch-all-pages';
import { useLoad } from '../../../core/http/use-load';
import { useTranslation } from '../../../core/i18n/use-translation';
import { useDocumentTitle } from '../../../core/routing/use-document-title';
import { ActionButton } from '../../../core/ui/ActionButton';
import { ErrorAlert } from '../../../core/ui/ErrorAlert';
import { LoadingStatus } from '../../../core/ui/LoadingStatus';
import { Notice } from '../../../core/ui/Notice';
import { gameCorrectionPath, gameReviewPath } from '../../game-review/game-review-paths';
import { fetchGameParticipants } from '../../game-review/services/game-review-api';
import { useLeague } from '../../leagues/league-context';
import { leaguePath } from '../../leagues/league-paths';
import { useCanManageLeague } from '../../leagues/use-can-manage-league';
import { fetchScorers } from '../../scorers/services/scorers-api';
import { fetchAllTeamEntries } from '../../team-entries/services/team-entries-api';
import { fetchTournament } from '../../tournaments/services/tournaments-api';
import { TOURNAMENT_ID_PARAM, tournamentGamesPath } from '../../tournaments/tournament-labels';
import { fetchUmpirePage } from '../../umpires/services/umpires-api';
import { fetchVenuePage } from '../../venues/services/venues-api';
import { GameForm } from '../components/GameForm';
import { GameItem } from '../components/GameItem';
import { GameScorerDialog } from '../components/GameScorerDialog';
import { GameStatusDialog } from '../components/GameStatusDialog';
import { gameAnchorId, type GameFormValues, toCreateGameRequest, toUpdateGameRequest } from '../game-form';
import { gameNamesOf, groupGamesByDate } from '../game-labels';
import { canSeeGameParticipants } from '../game-participants-access';
import { type GameStatusTarget, type GameStatusValues, toChangeGameStatusRequest } from '../game-status';
import { changeGameStatus, createGame, fetchAllGames, updateGame } from '../services/games-api';

/** What the page loads: the tournament, its games and, for an account that may write, the form's options. */
interface TournamentGames {
  readonly tournament: TournamentResponse;
  readonly games: readonly GameResponse[];
  readonly entries: readonly TeamEntryResponse[];
  readonly activeVenues: readonly VenueResponse[];
  readonly activeUmpires: readonly UmpireResponse[];
  readonly scorers: readonly ScorerResponse[];
}

/**
 * The games and, for an account that may write, the team entries, the active venues, the active
 * umpires and the scorers of the form.
 */
async function loadLists(
  leagueId: string,
  tournamentId: string,
  canWrite: boolean,
  signal?: AbortSignal,
): Promise<Omit<TournamentGames, 'tournament'>> {
  const [games, entries, activeVenues, activeUmpires, scorers] = await Promise.all([
    fetchAllGames(apiClient, leagueId, tournamentId, signal),
    // Only a writer needs the options of the form.
    canWrite ? fetchAllTeamEntries(apiClient, leagueId, tournamentId, signal) : Promise.resolve([]),
    canWrite
      ? fetchAllPages((page, limit) => fetchVenuePage(apiClient, leagueId, { page, limit, filter: 'active' }, signal))
      : Promise.resolve([]),
    canWrite
      ? fetchAllPages((page, limit) => fetchUmpirePage(apiClient, leagueId, { page, limit, filter: 'active' }, signal))
      : Promise.resolve([]),
    // Only the board (and the super admin) may read the scorers, with their emails.
    canWrite ? fetchScorers(apiClient, leagueId, signal) : Promise.resolve([]),
  ]);
  return { games, entries, activeVenues, activeUmpires, scorers };
}

/**
 * The games of one tournament (`/admin/leagues/:leagueId/tournaments/:tournamentId/games`). Everybody in
 * the league sees them grouped by league date, each with its time, teams, venue and status. An account
 * that may write schedules a new game, or edits one that is not cancelled, while the tournament is a
 * draft or active; a finished or cancelled tournament shows the list with a notice instead. Every member
 * sees the history of changes of each game and the result of a published one; the board reviews a
 * submitted one ("Revisar") or changes the scorer of a returned one ("Cambiar anotador"), and the board,
 * the scorers and the managers of its teams see who played.
 */
export function TournamentGamesPage() {
  const { t } = useTranslation();
  const league = useLeague();
  const canWrite = useCanManageLeague();
  const tournamentId = useParams()[TOURNAMENT_ID_PARAM] ?? '';

  const load = useCallback(
    async (signal: AbortSignal): Promise<TournamentGames> => {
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
        <TournamentGamesView initial={state.data} canWrite={canWrite} onReload={retry} />
      ) : (
        <>
          <PageHeader title={t('games.titleLoading')} />
          {state.status === 'loading' ? <LoadingStatus label={t('games.loading')} /> : null}
          {state.status === 'failed' ? (
            <>
              <ErrorAlert error={state.error} />
              <ActionButton icon="play" onClick={retry}>
                {t('games.retry')}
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
        {t('games.back')}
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

interface TournamentGamesViewProps {
  initial: TournamentGames;
  canWrite: boolean;
  /** Loads the tournament and its games again (after an edit based on an outdated game). */
  onReload: () => void;
}

/**
 * The loaded tournament and its games, one section per league date. A new game is added to the list
 * the API answered with, so it shows in its day at once, and is announced. An address with `#game-<id>`
 * (the "View game" link of a double booking) moves the focus, and so the scroll, to that game. An edited
 * game replaces its old version in the list, with its new history, and the save is announced.
 */
function TournamentGamesView({ initial, canWrite, onReload }: TournamentGamesViewProps) {
  const { t, locale } = useTranslation();
  const league = useLeague();
  const { state: session } = useSession();
  const { tournament, entries, activeVenues, activeUmpires, scorers } = initial;
  const [games, setGames] = useState(initial.games);
  const [creating, setCreating] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  /** The status change whose dialog is open. */
  const [statusChange, setStatusChange] = useState<{
    readonly gameId: string;
    readonly target: GameStatusTarget;
  } | null>(null);
  /** The returned game whose scorer change dialog is open. */
  const [scorerChangeId, setScorerChangeId] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const doneRef = useRef<HTMLDivElement>(null);
  const noticeId = useId();
  const title = t('games.title', { name: tournament.name });
  const { hash, key } = useLocation();

  useEffect(() => {
    // Only a game anchor; the browser does not scroll to a hash set by the router. `key` changes on every
    // navigation, so following the same "View game" link again moves the focus again.
    if (hash.startsWith(`#${gameAnchorId('')}`)) {
      document.getElementById(hash.slice(1))?.focus();
    }
  }, [hash, key]);

  function conflictPath({ gameId, tournamentId }: GameConflictDetails): string {
    return `${tournamentGamesPath(league.id, tournamentId)}#${gameAnchorId(gameId)}`;
  }

  useEffect(() => {
    if (done !== null) {
      doneRef.current?.focus();
    }
  }, [done]);

  const closed =
    tournament.status === TOURNAMENT_STATUSES.FINISHED || tournament.status === TOURNAMENT_STATUSES.CANCELLED;
  const canCreate = canWrite && !closed;
  // A finished tournament still takes the board's corrections of a published result; a cancelled one does not.
  const canCorrect = canWrite && tournament.status !== TOURNAMENT_STATUSES.CANCELLED;
  const notice = closed
    ? t(tournament.status === TOURNAMENT_STATUSES.FINISHED ? 'games.closedFinished' : 'games.closedCancelled')
    : undefined;

  const days = useMemo(() => groupGamesByDate(games), [games]);
  const names = useMemo(() => gameNamesOf(games, entries, activeVenues), [games, entries, activeVenues]);
  const editingGame = editingId === null ? undefined : games.find((game) => game.id === editingId);
  const scorerGame = scorerChangeId === null ? undefined : games.find((game) => game.id === scorerChangeId);
  const changingGame = statusChange === null ? undefined : games.find((game) => game.id === statusChange.gameId);
  // The venue of the edited (or rescheduled) game stays among the options even if it was deactivated since.
  const venuesFor = useCallback(
    (game: GameResponse | undefined): readonly GameVenue[] => {
      if (game === undefined || activeVenues.some((venue) => venue.id === game.venue.id)) {
        return activeVenues;
      }
      return [{ id: game.venue.id, name: game.venue.name }, ...activeVenues];
    },
    [activeVenues],
  );
  // The form only needs the id and the name of each umpire (the API sorts them by name).
  const umpireOptions = useMemo(
    () => activeUmpires.map((umpire) => ({ id: umpire.id, name: umpire.name })),
    [activeUmpires],
  );
  // The teams of the form by name, as on the teams screen.
  const sortedEntries = useMemo(
    () => [...entries].sort((a, b) => a.team.name.localeCompare(b.team.name, locale)),
    [entries, locale],
  );

  async function handleCreate(values: GameFormValues) {
    const created = await createGame(apiClient, league.id, tournament.id, toCreateGameRequest(values));
    setGames((current) => [...current, created]);
    setCreating(false);
    setDone(t('games.done', { home: created.home.team.name, away: created.away.team.name }));
  }

  async function handleStatusChange(game: GameResponse, target: GameStatusTarget, values: GameStatusValues) {
    const changed = await changeGameStatus(
      apiClient,
      league.id,
      tournament.id,
      game.id,
      toChangeGameStatusRequest(game, target, values),
    );
    setGames((current) => current.map((item) => (item.id === changed.id ? changed : item)));
    setStatusChange(null);
    setDone(t(`games.statusChange.${target}.done`, { home: changed.home.team.name, away: changed.away.team.name }));
  }

  async function handleScorerChange(game: GameResponse, scorerId: string) {
    // A returned game takes only its scorer: the body carries nothing else.
    const updated = await updateGame(apiClient, league.id, tournament.id, game.id, {
      revision: game.revision,
      scorerId,
    });
    setGames((current) => current.map((item) => (item.id === updated.id ? updated : item)));
    setScorerChangeId(null);
    setDone(t('games.scorerChange.done', { home: updated.home.team.name, away: updated.away.team.name }));
  }

  async function handleUpdate(game: GameResponse, values: GameFormValues) {
    const body = toUpdateGameRequest(game, values);
    if (body === undefined) {
      // Nothing changed: nothing to send.
      setEditingId(null);
      return;
    }
    const updated = await updateGame(apiClient, league.id, tournament.id, game.id, body);
    setGames((current) => current.map((item) => (item.id === updated.id ? updated : item)));
    setEditingId(null);
    setDone(t('games.updated', { home: updated.home.team.name, away: updated.away.team.name }));
  }

  return (
    <>
      <PageHeader title={title} describedBy={notice === undefined ? undefined : noticeId}>
        <p className="list-page-lead mb-0">{t('games.description')}</p>
        {canWrite ? null : <p className="text-body-secondary mt-2 mb-0">{t('games.readOnly')}</p>}
      </PageHeader>
      {notice === undefined ? null : (
        <Notice id={noticeId} variant="warning">
          {notice}
        </Notice>
      )}
      {/* Announces the new game; it receives the focus because the form that was used is gone. */}
      <div ref={doneRef} tabIndex={-1} role="status">
        {done === null || creating || editingId !== null ? null : <div className="alert alert-success">{done}</div>}
      </div>
      {canCreate && editingGame !== undefined ? (
        <GameForm
          key={editingGame.id}
          entries={sortedEntries}
          venues={venuesFor(editingGame)}
          umpires={umpireOptions}
          scorers={scorers}
          range={tournament}
          original={editingGame}
          onSubmit={(values) => handleUpdate(editingGame, values)}
          onCancel={() => {
            setEditingId(null);
          }}
          onReload={onReload}
          conflictPath={conflictPath}
        />
      ) : null}
      {canCreate && creating ? (
        <GameForm
          entries={sortedEntries}
          venues={activeVenues}
          umpires={umpireOptions}
          scorers={scorers}
          range={tournament}
          onSubmit={handleCreate}
          onCancel={() => {
            setCreating(false);
          }}
          conflictPath={conflictPath}
        />
      ) : null}
      {canCreate && !creating && editingId === null ? (
        <ActionButton
          icon="plus"
          className="w-100 mb-3"
          onClick={() => {
            setDone(null);
            setCreating(true);
          }}
        >
          {t('games.create')}
        </ActionButton>
      ) : null}
      {canCreate && statusChange !== null && changingGame !== undefined ? (
        <GameStatusDialog
          key={`${changingGame.id}-${statusChange.target}`}
          game={changingGame}
          target={statusChange.target}
          venues={venuesFor(changingGame)}
          range={tournament}
          onSubmit={(values) => handleStatusChange(changingGame, statusChange.target, values)}
          onClose={() => {
            setStatusChange(null);
          }}
          onReload={onReload}
        />
      ) : null}
      {canCreate && scorerGame !== undefined ? (
        <GameScorerDialog
          key={scorerGame.id}
          game={scorerGame}
          scorers={scorers}
          onSubmit={(scorerId) => handleScorerChange(scorerGame, scorerId)}
          onClose={() => {
            setScorerChangeId(null);
          }}
          onReload={onReload}
        />
      ) : null}
      {days.length === 0 ? (
        <p className="list-empty">{canCreate ? t('games.emptyWriter') : t('games.empty')}</p>
      ) : (
        days.map((day) => {
          const heading = formatCalendarDate(day.date, locale);
          return (
            <section key={day.date} className="mb-4">
              <h2 className="h5">{heading}</h2>
              <ul className="list-group" aria-label={heading}>
                {day.games.map((game) => (
                  <GameItem
                    key={game.id}
                    game={game}
                    names={names}
                    onEdit={
                      canCreate
                        ? () => {
                            setDone(null);
                            setCreating(false);
                            setEditingId(game.id);
                          }
                        : undefined
                    }
                    onChangeScorer={
                      canCreate
                        ? () => {
                            setDone(null);
                            setScorerChangeId(game.id);
                          }
                        : undefined
                    }
                    onStatusChange={
                      canCreate
                        ? (target) => {
                            setDone(null);
                            setStatusChange({ gameId: game.id, target });
                          }
                        : undefined
                    }
                    // The review needs an open tournament, as every write of its games.
                    reviewPath={canCreate ? gameReviewPath(league.id, tournament.id, game.id) : undefined}
                    correctionPath={canCorrect ? gameCorrectionPath(league.id, tournament.id, game.id) : undefined}
                    loadParticipants={
                      session.status === 'authenticated' && canSeeGameParticipants(session.me, league.id, game)
                        ? () => fetchGameParticipants(apiClient, league.id, tournament.id, game.id)
                        : undefined
                    }
                  />
                ))}
              </ul>
            </section>
          );
        })
      )}
    </>
  );
}
