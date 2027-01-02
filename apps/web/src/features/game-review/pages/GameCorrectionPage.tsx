import '../../../core/ui/list-page.css';
import '../../game-capture/game-capture.css';

import {
  BASEBALL_ERROR_CODES,
  GAME_LIMITS,
  GAME_REPORT_LIMITS,
  GAME_REPORT_STATUSES,
  GAME_STATUSES,
  type GameReportResponse,
  type GameReportRosterResponse,
  type GameResponse,
  gameScoreLabel,
} from '@baseball-tournaments/contracts/baseball';
import { textLength } from '@baseball-tournaments/contracts/core';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import type { SubmitEvent } from 'react';
import Container from 'react-bootstrap/Container';
import Form from 'react-bootstrap/Form';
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
import { ParticipantsPicker } from '../../game-capture/components/ParticipantsPicker';
import { ReportSummary } from '../../game-capture/components/ReportSummary';
import { ScoreFields } from '../../game-capture/components/ScoreFields';
import { TiebreakFields } from '../../game-capture/components/TiebreakFields';
import {
  captureFormValuesOf,
  type CaptureFormProblems,
  type CaptureFormValues,
  changeSheetNumber,
  checkCaptureForm,
  hasCaptureProblems,
  isTied,
  pickerPlayersOf,
  sameCaptureValues,
  summaryOfValues,
  toDraftRequest,
  toggleParticipant,
} from '../../game-capture/game-capture-form';
import { GAME_ID_PARAM } from '../../game-capture/game-capture-paths';
import { fetchCaptureGame, fetchGameReport, fetchGameReportRoster } from '../../game-capture/services/game-reports-api';
import { useLeague } from '../../leagues/league-context';
import { TOURNAMENT_ID_PARAM, tournamentGamesPath } from '../../tournaments/tournament-labels';
import { ReviewDialog } from '../components/ReviewDialog';
import { correctionReasonProblem } from '../review-warnings';
import { correctGameReport } from '../services/game-review-api';

/** What the page loads: the game, its report (`null`: none) and the roster of the game's day. */
interface CorrectionData {
  readonly game: GameResponse;
  readonly report: GameReportResponse | null;
  readonly roster: GameReportRosterResponse;
}

/** Refusals that mean someone else changed the game or its result: the dialog says so in its own words. */
const CHANGED_CODES: readonly string[] = [
  BASEBALL_ERROR_CODES.GAME_REVISION_CONFLICT,
  BASEBALL_ERROR_CODES.GAME_REPORT_REVISION_CONFLICT,
];

/**
 * The board's correction of a published result
 * (`/admin/leagues/:leagueId/tournaments/:tournamentId/games/:gameId/correction`), reached from "Corregir
 * resultado" on a published game. It loads the game, the approved version (the latest) and the roster of the
 * game's day, and prefills the capture form with the published result. Only the board reaches it
 * (`RequireLeagueManager`); the API checks again.
 */
export function GameCorrectionPage() {
  const { t } = useTranslation();
  const league = useLeague();
  const params = useParams();
  const tournamentId = params[TOURNAMENT_ID_PARAM] ?? '';
  const gameId = params[GAME_ID_PARAM] ?? '';
  useDocumentTitle(t('gameReview.correction.title'), t('app.name'));
  const load = useCallback(
    async (signal: AbortSignal): Promise<CorrectionData> => {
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
    <Container className="capture-page">
      <Link to={gamesPath} className="d-inline-block mb-2 py-2">
        {t('gameReview.back')}
      </Link>
      <header className="list-page-header mb-4">
        <h1 className="text-break">{t('gameReview.correction.title')}</h1>
        {state.status === 'loaded' ? <GameLines game={state.data.game} /> : null}
      </header>
      {state.status === 'loading' ? <LoadingStatus label={t('gameReview.correction.loading')} /> : null}
      {state.status === 'failed' ? (
        <>
          <ErrorAlert error={state.error} />
          <ActionButton icon="refresh" onClick={retry}>
            {t('gameReview.retry')}
          </ActionButton>
        </>
      ) : null}
      {state.status === 'loaded' ? (
        <CorrectionContent
          key={`${String(state.data.game.revision)}-${state.data.report?.id ?? 'none'}`}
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

interface CorrectionContentProps {
  data: CorrectionData;
  leagueId: string;
  tournamentId: string;
  gamesPath: string;
  onReload: () => void;
}

/**
 * A published game with its approved version gets the form; any other game says that only a published
 * result is corrected. After the correction the page says what changed (announced, with the focus) and
 * links back to the games.
 */
function CorrectionContent({ data, leagueId, tournamentId, gamesPath, onReload }: CorrectionContentProps) {
  const { t } = useTranslation();
  const { game, report, roster } = data;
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
  if (game.status !== GAME_STATUSES.PUBLISHED || report?.status !== GAME_REPORT_STATUSES.APPROVED) {
    return (
      <>
        <Notice variant="warning">{t('gameReview.correction.notPublished')}</Notice>
        <ActionLink to={gamesPath} icon="previous">
          {t('gameReview.toGames')}
        </ActionLink>
      </>
    );
  }
  return (
    <CorrectionForm
      game={game}
      report={report}
      roster={roster}
      leagueId={leagueId}
      tournamentId={tournamentId}
      onReload={onReload}
      onDone={setDone}
    />
  );
}

interface CorrectionFormProps {
  game: GameResponse;
  report: GameReportResponse;
  roster: GameReportRosterResponse;
  leagueId: string;
  tournamentId: string;
  onReload: () => void;
  /** Called with the text of what changed once the API has the correction. */
  onDone: (text: string) => void;
}

/**
 * The capture form prefilled with the published result (score, innings, coin toss, players with their
 * sheet numbers) and a required reason. "Revisar corrección" checks the form (the first field with a
 * problem gets the focus) and that something changed, then asks for confirmation in a dialog with the
 * score before and after; the correction sends the game's revision the screen has.
 */
function CorrectionForm({ game, report, roster, leagueId, tournamentId, onReload, onDone }: CorrectionFormProps) {
  const { t } = useTranslation();
  const id = useId();
  const sides = { homeEntryId: game.home.entryId, awayEntryId: game.away.entryId };
  const [published] = useState<CaptureFormValues>(() => captureFormValuesOf(report));
  const [values, setValues] = useState<CaptureFormValues>(published);
  const [reason, setReason] = useState('');
  const [problems, setProblems] = useState<CaptureFormProblems>({});
  const [reasonProblem, setReasonProblem] = useState<'required' | 'tooLong' | undefined>(undefined);
  const [status, setStatus] = useState('');
  const [confirming, setConfirming] = useState(false);
  const reasonRef = useRef<HTMLTextAreaElement>(null);

  const inningsId = `${id}-innings`;
  const tieId = `${id}-tie`;
  const homeId = `${id}-home`;
  const awayId = `${id}-away`;
  const reasonId = `${id}-reason`;
  const reasonHelpId = `${reasonId}-help`;
  const reasonCountId = `${reasonId}-count`;
  const reasonErrorId = `${reasonId}-error`;
  const max = GAME_LIMITS.reason.maxLength;
  const reasonText =
    reasonProblem === 'required'
      ? t('gameReview.correction.reasonRequired')
      : reasonProblem === 'tooLong'
        ? t('gameReview.correction.reasonTooLong', { max })
        : undefined;

  const change = (next: CaptureFormValues) => {
    setValues(next);
    setStatus('');
  };

  const focusFirstProblem = (found: CaptureFormProblems, reasonFound: boolean) => {
    const target = found.innings
      ? inningsId
      : found.tie
        ? `${tieId}-home`
        : found.home
          ? `${homeId}-first`
          : found.away
            ? `${awayId}-first`
            : undefined;
    if (target !== undefined) {
      document.getElementById(target)?.focus();
    } else if (reasonFound) {
      reasonRef.current?.focus();
    }
  };

  const review = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const found = checkCaptureForm(values, sides);
    const reasonFound = correctionReasonProblem(reason);
    setProblems(found);
    setReasonProblem(reasonFound);
    if (hasCaptureProblems(found) || reasonFound !== undefined) {
      setStatus(t('gameReview.correction.problems'));
      focusFirstProblem(found, reasonFound !== undefined);
      return;
    }
    if (sameCaptureValues(values, published)) {
      setStatus(t('gameReview.correction.unchanged'));
      return;
    }
    setStatus('');
    setConfirming(true);
  };

  const from = gameScoreLabel(report.result);
  const to = gameScoreLabel(values);
  const scoreChange = t('gameReview.correction.scoreChange', {
    home: game.home.team.name,
    away: game.away.team.name,
    from,
    to,
  });

  const send = async () => {
    const { result, participants } = toDraftRequest(values, sides, undefined);
    await correctGameReport(apiClient, leagueId, tournamentId, game.id, {
      gameRevision: game.revision,
      result,
      participants,
      reason: reason.trim(),
    });
    setConfirming(false);
    onDone(t('gameReview.correction.done', { change: t('games.history.fromTo', { from, to }) }));
  };

  return (
    <Form noValidate onSubmit={review}>
      <p className="fw-semibold text-break">
        {t('gameReview.correction.published', {
          score: t('games.result.score', {
            home: game.home.team.name,
            homeRuns: report.result.homeRuns,
            awayRuns: report.result.awayRuns,
            away: game.away.team.name,
          }),
        })}
      </p>
      <p className="text-body-secondary">{t('gameReview.correction.explain')}</p>
      <ScoreFields
        homeTeam={game.home.team.name}
        awayTeam={game.away.team.name}
        homeRuns={values.homeRuns}
        awayRuns={values.awayRuns}
        innings={values.innings}
        inningsProblem={
          problems.innings ? t('gameCapture.score.inningsInvalid', GAME_REPORT_LIMITS.innings) : undefined
        }
        onHomeRuns={(runs) => {
          change({ ...values, homeRuns: runs });
        }}
        onAwayRuns={(runs) => {
          change({ ...values, awayRuns: runs });
        }}
        onInnings={(text) => {
          change({ ...values, innings: text });
        }}
        inningsId={inningsId}
      />
      {isTied(values) ? (
        <TiebreakFields
          idBase={tieId}
          home={game.home}
          away={game.away}
          winnerEntryId={values.winnerEntryId}
          missing={problems.tie === true}
          onWinner={(entryId) => {
            change({ ...values, winnerEntryId: entryId });
          }}
        />
      ) : null}
      {(
        [
          [homeId, t('gameCapture.home'), game.home, problems.home],
          [awayId, t('gameCapture.away'), game.away, problems.away],
        ] as const
      ).map(([idBase, sideLabel, side, missing]) => (
        <ParticipantsPicker
          key={side.entryId}
          idBase={idBase}
          side={sideLabel}
          team={side.team.name}
          entryId={side.entryId}
          players={pickerPlayersOf(roster, report, side.entryId)}
          checked={values.checked}
          problem={missing ? t('gameCapture.participants.missing') : undefined}
          longSheetNumbers={problems.sheetNumbers ?? []}
          onToggle={(rosterEntryId, teamEntryId, isChecked) => {
            change(toggleParticipant(values, rosterEntryId, teamEntryId, isChecked));
          }}
          onSheetNumber={(rosterEntryId, text) => {
            change(changeSheetNumber(values, rosterEntryId, text));
          }}
        />
      ))}
      <Form.Group controlId={reasonId} className="mb-4">
        <Form.Label className="h4">{t('gameReview.correction.reason')}</Form.Label>
        <Form.Control
          ref={reasonRef}
          as="textarea"
          rows={3}
          size="lg"
          value={reason}
          isInvalid={reasonText !== undefined}
          aria-invalid={reasonText !== undefined}
          aria-describedby={
            reasonText === undefined
              ? `${reasonHelpId} ${reasonCountId}`
              : `${reasonErrorId} ${reasonHelpId} ${reasonCountId}`
          }
          onChange={(event) => {
            setReason(event.target.value);
            setReasonProblem(undefined);
            setStatus('');
          }}
        />
        <Form.Control.Feedback type="invalid" id={reasonErrorId}>
          {reasonText}
        </Form.Control.Feedback>
        <Form.Text id={reasonHelpId} className="d-block">
          {t('gameReview.correction.reasonHelp', { max })}
        </Form.Text>
        <Form.Text id={reasonCountId} className="d-block">
          {t('gameReview.correction.reasonCount', { count: textLength(reason.trim()), max })}
        </Form.Text>
      </Form.Group>
      <p role="status" aria-live="polite" className="fw-semibold mb-2">
        {status}
      </p>
      <ActionButton type="submit" variant="primary" icon="check" className="w-100">
        {t('gameReview.correction.review')}
      </ActionButton>
      {confirming ? (
        <ReviewDialog
          title={t('gameReview.correction.confirmTitle')}
          confirmLabel={t('gameReview.correction.confirm')}
          sendingLabel={t('gameReview.correction.sending')}
          confirmIcon="check"
          onConfirm={send}
          onClose={() => {
            setConfirming(false);
          }}
          onReload={onReload}
          errorText={(code) => (CHANGED_CODES.includes(code) ? t('gameReview.correction.changed') : undefined)}
        >
          <p className="fw-semibold text-break">{scoreChange}</p>
          <ReportSummary game={game} summary={summaryOfValues(values, sides)} />
          <p className="text-break">{t('gameReview.correction.reasonLine', { reason: reason.trim() })}</p>
          <p className="fw-semibold mb-0">{t('gameReview.correction.final')}</p>
        </ReviewDialog>
      ) : null}
    </Form>
  );
}
