import '../../../core/ui/list-page.css';
import '../game-review.css';

import {
  BASEBALL_ERROR_CODES,
  GAME_REPORT_STATUSES,
  GAME_STATUSES,
  type GameReportResponse,
  type GameReportRosterResponse,
  type GameResponse,
  leagueDateTimeOf,
} from '@baseball-tournaments/contracts/baseball';
import { useCallback, useEffect, useRef, useState } from 'react';
import Container from 'react-bootstrap/Container';
import { Link, useParams } from 'react-router';

import { apiClient } from '../../../app/session';
import { formatCalendarDate } from '../../../core/dates/calendar-date';
import { useLoad } from '../../../core/http/use-load';
import { useTranslation } from '../../../core/i18n/use-translation';
import { useDocumentTitle } from '../../../core/routing/use-document-title';
import { ActionButton, ActionLink } from '../../../core/ui/ActionButton';
import { ErrorAlert } from '../../../core/ui/ErrorAlert';
import { LoadingStatus } from '../../../core/ui/LoadingStatus';
import { Notice } from '../../../core/ui/Notice';
import { ReportSummary } from '../../game-capture/components/ReportSummary';
import { summaryOfReport } from '../../game-capture/game-capture-form';
import { GAME_ID_PARAM } from '../../game-capture/game-capture-paths';
import { fetchCaptureGame, fetchGameReport, fetchGameReportRoster } from '../../game-capture/services/game-reports-api';
import { useLeague } from '../../leagues/league-context';
import { TOURNAMENT_ID_PARAM, tournamentGamesPath } from '../../tournaments/tournament-labels';
import { ReturnReportDialog } from '../components/ReturnReportDialog';
import { ReviewDialog } from '../components/ReviewDialog';
import { ReviewParticipants } from '../components/ReviewParticipants';
import { type ReviewWarning, reviewWarningsOf } from '../review-warnings';
import { approveGameReport, returnGameReport } from '../services/game-review-api';

/**
 * Refusals of an approval because of the players marked: approving again cannot fix them, so the dialog
 * points the board to "Devolver al anotador".
 */
const PARTICIPANT_CODES: readonly string[] = [
  BASEBALL_ERROR_CODES.GAME_PARTICIPANTS_INVALID,
  BASEBALL_ERROR_CODES.GAME_PARTICIPANT_INVALID,
];

/** What the page loads: the game, its report (`null`: none) and the roster of the game's day. */
interface ReviewData {
  readonly game: GameResponse;
  readonly report: GameReportResponse | null;
  readonly roster: GameReportRosterResponse;
}

/**
 * The board's review of a submitted result
 * (`/admin/leagues/:leagueId/tournaments/:tournamentId/games/:gameId/review`, D9), reached from "Revisar" on
 * the games of the tournament. Only the board reaches it (`RequireLeagueManager`); the API checks again.
 */
export function GameReviewPage() {
  const { t } = useTranslation();
  const league = useLeague();
  const params = useParams();
  const tournamentId = params[TOURNAMENT_ID_PARAM] ?? '';
  const gameId = params[GAME_ID_PARAM] ?? '';
  useDocumentTitle(t('gameReview.title'), t('app.name'));
  const load = useCallback(
    async (signal: AbortSignal): Promise<ReviewData> => {
      const [game, report, roster] = await Promise.all([
        fetchCaptureGame(apiClient, league.id, tournamentId, gameId, signal),
        fetchGameReport(apiClient, league.id, tournamentId, gameId, signal),
        fetchGameReportRoster(apiClient, league.id, tournamentId, gameId, signal),
      ]);
      return { game, report, roster };
    },
    [league.id, tournamentId, gameId],
  );
  const { state, retry } = useLoad(load);
  const gamesPath = tournamentGamesPath(league.id, tournamentId);

  return (
    <Container className="review-page">
      <Link to={gamesPath} className="d-inline-block mb-2 py-2">
        {t('gameReview.back')}
      </Link>
      <header className="list-page-header mb-4">
        <h1 className="text-break">{t('gameReview.title')}</h1>
        {state.status === 'loaded' ? <GameLines game={state.data.game} /> : null}
      </header>
      {state.status === 'loading' ? <LoadingStatus label={t('gameReview.loading')} /> : null}
      {state.status === 'failed' ? (
        <>
          <ErrorAlert error={state.error} />
          <ActionButton icon="refresh" onClick={retry}>
            {t('gameReview.retry')}
          </ActionButton>
        </>
      ) : null}
      {state.status === 'loaded' ? (
        <ReviewContent
          key={`${String(state.data.game.revision)}-${String(state.data.report?.revision ?? 0)}`}
          data={state.data}
          leagueId={league.id}
          tournamentId={tournamentId}
          gamesPath={gamesPath}
          onReload={retry}
        />
      ) : null}
    </Container>
  );
}

/** Who plays, when and where, under the heading. */
function GameLines({ game }: { game: GameResponse }) {
  const { t, locale } = useTranslation();
  return (
    <>
      <p className="list-page-lead fw-semibold mb-1 text-break">
        {t('gameReview.matchup', { away: game.away.team.name, home: game.home.team.name })}
      </p>
      <p className="mb-0 text-body-secondary text-break">
        {t('gameReview.when', {
          date: formatCalendarDate(game.startDate, locale),
          time: game.startTime,
          venue: game.venue.name,
        })}
      </p>
    </>
  );
}

interface ReviewContentProps {
  data: ReviewData;
  leagueId: string;
  tournamentId: string;
  gamesPath: string;
  onReload: () => void;
}

/** The text of a game that is not waiting for review. */
function notInReviewKey(game: GameResponse) {
  switch (game.status) {
    case GAME_STATUSES.PUBLISHED:
      return 'gameReview.notInReview.published' as const;
    case GAME_STATUSES.RETURNED:
      return 'gameReview.notInReview.returned' as const;
    default:
      return 'gameReview.notInReview.other' as const;
  }
}

/**
 * The submitted report: when it was sent, the score, the players of each team and the warnings, then
 * "Aprobar y publicar" (the main action) and "Devolver al anotador", each confirmed in a dialog. After a
 * decision the page says what happened (announced, with the focus) and links back to the games.
 */
function ReviewContent({ data, leagueId, tournamentId, gamesPath, onReload }: ReviewContentProps) {
  const { t, locale } = useTranslation();
  const { game, report, roster } = data;
  const [dialog, setDialog] = useState<'approve' | 'return' | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const doneRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (done !== null) {
      doneRef.current?.focus();
    }
  }, [done]);

  if (done !== null) {
    return (
      <div ref={doneRef} tabIndex={-1} role="status">
        <Notice variant="success">{done}</Notice>
        <ActionLink to={gamesPath} icon="previous">
          {t('gameReview.toGames')}
        </ActionLink>
      </div>
    );
  }
  if (game.status !== GAME_STATUSES.SUBMITTED || report?.status !== GAME_REPORT_STATUSES.SUBMITTED) {
    return (
      <>
        <Notice variant="warning">{t(notInReviewKey(game))}</Notice>
        <ActionLink to={gamesPath} icon="previous">
          {t('gameReview.toGames')}
        </ActionLink>
      </>
    );
  }

  const revisions = { gameRevision: game.revision, reportRevision: report.revision };
  const summary = summaryOfReport(report, game.home.entryId);
  const scoreText = t('gameCapture.submit.score', {
    away: game.away.team.name,
    awayRuns: summary.awayRuns,
    home: game.home.team.name,
    homeRuns: summary.homeRuns,
  });
  const at = leagueDateTimeOf(new Date(report.submittedAt ?? report.updatedAt));
  const warnings = reviewWarningsOf(report, roster);

  const approve = async () => {
    await approveGameReport(apiClient, leagueId, tournamentId, game.id, revisions);
    setDialog(null);
    setDone(t('gameReview.approve.done', { score: scoreText }));
  };
  const sendBack = async (comment: string) => {
    await returnGameReport(apiClient, leagueId, tournamentId, game.id, { ...revisions, comment });
    setDialog(null);
    setDone(t('gameReview.return.done'));
  };

  return (
    <>
      <p className="text-body-secondary">
        {t('gameReview.submittedAt', { date: formatCalendarDate(at.date, locale), time: at.time })}
      </p>
      <ReportSummary game={game} summary={summary} />
      {warnings.length === 0 ? null : <ReviewWarnings warnings={warnings} />}
      {(
        [
          [t('gameReview.home'), game.home],
          [t('gameReview.away'), game.away],
        ] as const
      ).map(([role, side]) => (
        <ReviewParticipants
          key={side.entryId}
          role={role}
          side={side}
          participants={report.participants.filter(({ teamEntryId }) => teamEntryId === side.entryId)}
        />
      ))}
      <div className="action-stack">
        <ActionButton
          icon="check"
          variant="primary"
          className="w-100"
          onClick={() => {
            setDialog('approve');
          }}
        >
          {t('gameReview.actions.approve')}
        </ActionButton>
        <ActionButton
          icon="previous"
          className="w-100 mt-3"
          onClick={() => {
            setDialog('return');
          }}
        >
          {t('gameReview.actions.return')}
        </ActionButton>
      </div>
      {dialog === 'approve' ? (
        <ReviewDialog
          title={t('gameReview.approve.title')}
          confirmLabel={t('gameReview.approve.confirm')}
          sendingLabel={t('gameReview.approve.sending')}
          confirmIcon="check"
          onConfirm={approve}
          onClose={() => {
            setDialog(null);
          }}
          onReload={onReload}
          errorHint={(code) => (PARTICIPANT_CODES.includes(code) ? t('gameReview.approve.useReturn') : undefined)}
        >
          <ReportSummary game={game} summary={summary} />
          <p className="fw-semibold mb-0">{t('gameReview.approve.final')}</p>
        </ReviewDialog>
      ) : null}
      {dialog === 'return' ? (
        <ReturnReportDialog
          onReturn={sendBack}
          onClose={() => {
            setDialog(null);
          }}
          onReload={onReload}
        />
      ) : null}
    </>
  );
}

/** The informational warnings, in a notice with a heading; they never block the approval. */
function ReviewWarnings({ warnings }: { warnings: readonly ReviewWarning[] }) {
  const { t } = useTranslation();
  return (
    <Notice variant="warning">
      <h2 className="h5">{t('gameReview.warnings.title')}</h2>
      <p className="mb-2">{t('gameReview.warnings.help')}</p>
      <ul className="mb-0">
        {warnings.map(({ kind, participant }) => (
          <li key={`${kind}-${participant.rosterEntryId}`} className="text-break">
            {t(`gameReview.warnings.${kind}`, {
              number: participant.number,
              name:
                participant.player === null
                  ? t('gameReview.players.hiddenPlayer')
                  : `${participant.player.firstName} ${participant.player.lastName}`,
              sheetNumber: participant.sheetNumber ?? '',
            })}
          </li>
        ))}
      </ul>
    </Notice>
  );
}
