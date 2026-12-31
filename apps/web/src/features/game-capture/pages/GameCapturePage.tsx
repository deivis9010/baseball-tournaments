import '../../../core/ui/list-page.css';
import '../game-capture.css';

import {
  BASEBALL_ERROR_CODES,
  GAME_REPORT_LIMITS,
  GAME_REPORT_STATUSES,
  GAME_STATUSES,
  type GameReportResponse,
  type GameReportRosterResponse,
  type GameResponse,
  isGameCapturable,
  leagueDateTimeOf,
  leagueToday,
} from '@baseball-tournaments/contracts/baseball';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import type { SubmitEvent } from 'react';
import Container from 'react-bootstrap/Container';
import Form from 'react-bootstrap/Form';
import { Link, useParams } from 'react-router';

import { apiClient } from '../../../app/session';
import { formatCalendarDate } from '../../../core/dates/calendar-date';
import { ApiError } from '../../../core/http/api-error';
import { useLoad } from '../../../core/http/use-load';
import { useTranslation } from '../../../core/i18n/use-translation';
import { useDocumentTitle } from '../../../core/routing/use-document-title';
import { ActionButton } from '../../../core/ui/ActionButton';
import { ErrorAlert } from '../../../core/ui/ErrorAlert';
import { LoadingStatus } from '../../../core/ui/LoadingStatus';
import { Notice } from '../../../core/ui/Notice';
import { useLeague } from '../../leagues/league-context';
import { myGamesPath } from '../../my-games/my-games-paths';
import { TOURNAMENT_ID_PARAM } from '../../tournaments/tournament-labels';
import { ParticipantsPicker } from '../components/ParticipantsPicker';
import { ScoreFields } from '../components/ScoreFields';
import { SubmitReportDialog } from '../components/SubmitReportDialog';
import { SubmittedReport } from '../components/SubmittedReport';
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
} from '../game-capture-form';
import { GAME_ID_PARAM } from '../game-capture-paths';
import {
  fetchCaptureGame,
  fetchGameReport,
  fetchGameReportRoster,
  saveGameReportDraft,
  submitGameReport,
} from '../services/game-reports-api';

/** What the page loads: the game, the roster of both sides and the saved report (`null`: none yet). */
interface CaptureData {
  readonly game: GameResponse;
  readonly roster: GameReportRosterResponse;
  readonly report: GameReportResponse | null;
}

/**
 * Codes after which the screen is out of date (someone saved the draft, the game or the roster changed):
 * the form offers "Recargar" next to the error.
 */
const RELOAD_CODES: readonly string[] = [
  BASEBALL_ERROR_CODES.GAME_REPORT_REVISION_CONFLICT,
  BASEBALL_ERROR_CODES.GAME_REVISION_CONFLICT,
  BASEBALL_ERROR_CODES.GAME_NOT_CAPTURABLE,
  BASEBALL_ERROR_CODES.GAME_PARTICIPANT_INVALID,
  BASEBALL_ERROR_CODES.TOURNAMENT_CLOSED,
];

function needsReload(error: unknown): boolean {
  return error instanceof ApiError && RELOAD_CODES.includes(error.code);
}

/**
 * The capture of a game's result by its assigned scorer
 * (`/admin/leagues/:leagueId/tournaments/:tournamentId/games/:gameId/capture`, N2, quick capture), reached
 * from "Mis partidos". It loads the game, the roster of both sides and the saved draft (or the returned
 * version) together; only a scorer of the league reaches it (`RequireLeagueScorer`) and the API checks
 * that it is the game's scorer.
 */
export function GameCapturePage() {
  const { t } = useTranslation();
  const league = useLeague();
  const params = useParams();
  const tournamentId = params[TOURNAMENT_ID_PARAM] ?? '';
  const gameId = params[GAME_ID_PARAM] ?? '';
  useDocumentTitle(t('gameCapture.title'), t('app.name'));
  const load = useCallback(
    async (signal: AbortSignal): Promise<CaptureData> => {
      const [game, roster, report] = await Promise.all([
        fetchCaptureGame(apiClient, league.id, tournamentId, gameId, signal),
        fetchGameReportRoster(apiClient, league.id, tournamentId, gameId, signal),
        fetchGameReport(apiClient, league.id, tournamentId, gameId, signal),
      ]);
      return { game, roster, report };
    },
    [league.id, tournamentId, gameId],
  );
  const { state, retry } = useLoad(load);

  return (
    <Container className="capture-page">
      <Link to={myGamesPath(league.id)} className="d-inline-block mb-2 py-2">
        {t('gameCapture.back')}
      </Link>
      <header className="list-page-header mb-4">
        <h1 className="text-break">{t('gameCapture.title')}</h1>
        {state.status === 'loaded' ? <GameSummary game={state.data.game} /> : null}
      </header>
      {state.status === 'loading' ? <LoadingStatus label={t('gameCapture.loading')} /> : null}
      {state.status === 'failed' ? (
        <>
          <ErrorAlert error={state.error} />
          <ActionButton icon="refresh" onClick={retry}>
            {t('gameCapture.retry')}
          </ActionButton>
        </>
      ) : null}
      {state.status === 'loaded' ? (
        <CaptureContent
          // A reload starts the form again from what the API has.
          key={`${state.data.report?.id ?? 'new'}-${String(state.data.report?.revision ?? 0)}-${String(state.data.game.revision)}`}
          data={state.data}
          leagueId={league.id}
          tournamentId={tournamentId}
          onReload={retry}
        />
      ) : null}
    </Container>
  );
}

/** Who plays, when and where, under the heading. */
function GameSummary({ game }: { game: GameResponse }) {
  const { t, locale } = useTranslation();
  return (
    <>
      <p className="list-page-lead fw-semibold mb-1 text-break">
        {t('gameCapture.matchup', { away: game.away.team.name, home: game.home.team.name })}
      </p>
      <p className="mb-0 text-body-secondary text-break">
        {t('gameCapture.when', {
          date: formatCalendarDate(game.startDate, locale),
          time: game.startTime,
          venue: game.venue.name,
        })}
      </p>
    </>
  );
}

interface CaptureContentProps {
  data: CaptureData;
  leagueId: string;
  tournamentId: string;
  onReload: () => void;
}

/**
 * The notices of the game and, when it may be captured today, the form; once submitted (now or before),
 * the read-only summary of what was sent.
 */
function CaptureContent({ data, leagueId, tournamentId, onReload }: CaptureContentProps) {
  const { t, locale } = useTranslation();
  const { game, report } = data;
  const [submitted, setSubmitted] = useState<GameReportResponse | null>(null);
  const submittedRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (submitted !== null) {
      submittedRef.current?.focus();
    }
  }, [submitted]);

  if (submitted !== null) {
    return <SubmittedReport game={game} report={submitted} focusRef={submittedRef} />;
  }
  if (game.status === GAME_STATUSES.SUBMITTED && report?.status === GAME_REPORT_STATUSES.SUBMITTED) {
    return <SubmittedReport game={game} report={report} />;
  }
  if (!isGameCapturable(game.status)) {
    return <Notice variant="warning">{t('gameCapture.notCapturable')}</Notice>;
  }
  if (game.startDate > leagueToday(new Date())) {
    return (
      <Notice variant="warning">
        {t('gameCapture.notStarted', { date: formatCalendarDate(game.startDate, locale) })}
      </Notice>
    );
  }
  return (
    <>
      {game.status === 'returned' ? (
        <Notice variant="warning">
          <p className="fw-semibold mb-1">{t('gameCapture.returned.title')}</p>
          <p className="mb-0 text-break">
            {report?.reviewComment === undefined
              ? t('gameCapture.returned.noComment')
              : t('gameCapture.returned.comment', { comment: report.reviewComment })}
          </p>
        </Notice>
      ) : null}
      <CaptureForm
        data={data}
        leagueId={leagueId}
        tournamentId={tournamentId}
        onReload={onReload}
        onSubmitted={setSubmitted}
      />
    </>
  );
}

/** The time a draft was saved, on the league's wall clock. */
function savedAtOf(updatedAt: string): { readonly date: string; readonly time: string } {
  return leagueDateTimeOf(new Date(updatedAt));
}

interface CaptureFormProps extends CaptureContentProps {
  /** Called with the submitted version once the board has it. */
  onSubmitted: (report: GameReportResponse) => void;
}

/**
 * The quick capture: the score (steppers), the innings, the coin toss only while the runs are equal, and
 * the players of each team. "Guardar borrador" checks the form first (the first field with a problem gets
 * the focus), then saves from the draft's revision; the result is announced in a live region. A refusal
 * shows its translated text; when the screen is out of date it offers "Recargar".
 *
 * "Enviar a revisión" sends exactly what is saved: it is enabled only with a saved draft and no change
 * since the last save (otherwise its help says to save first). It asks for confirmation in a dialog with
 * the summary; the submission sends the game's and the draft's revisions the screen has.
 */
function CaptureForm({ data, leagueId, tournamentId, onReload, onSubmitted }: CaptureFormProps) {
  const { t, locale } = useTranslation();
  const { game, roster, report } = data;
  const id = useId();
  const sides = { homeEntryId: game.home.entryId, awayEntryId: game.away.entryId };
  const [values, setValues] = useState<CaptureFormValues>(() => captureFormValuesOf(report));
  // What the stored draft holds: "Enviar a revisión" sends only that.
  const [savedValues, setSavedValues] = useState<CaptureFormValues>(() => captureFormValuesOf(report));
  const [confirming, setConfirming] = useState(false);
  // A returned version is not a draft: the first save creates the draft (no revision).
  const [revision, setRevision] = useState<number | undefined>(
    report?.status === 'draft' ? report.revision : undefined,
  );
  const [problems, setProblems] = useState<CaptureFormProblems>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [status, setStatus] = useState('');
  const errorRef = useRef<HTMLDivElement>(null);
  const savingRef = useRef(false);

  const inningsId = `${id}-innings`;
  const tieId = `${id}-tie`;
  const homeId = `${id}-home`;
  const awayId = `${id}-away`;
  const submitHelpId = `${id}-submit-help`;

  const change = (next: CaptureFormValues) => {
    setValues(next);
    setStatus('');
  };

  const focusFirstProblem = (found: CaptureFormProblems) => {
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
    }
  };

  const submit = async (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (savingRef.current) {
      return;
    }
    const found = checkCaptureForm(values, sides);
    setProblems(found);
    setError(null);
    if (hasCaptureProblems(found)) {
      setStatus(t('gameCapture.problems'));
      focusFirstProblem(found);
      return;
    }
    savingRef.current = true;
    setSaving(true);
    setStatus(t('gameCapture.saving'));
    try {
      const saved = await saveGameReportDraft(
        apiClient,
        leagueId,
        tournamentId,
        game.id,
        toDraftRequest(values, sides, revision),
      );
      setRevision(saved.revision);
      setSavedValues(values);
      setStatus(t('gameCapture.saved', { time: savedAtOf(saved.updatedAt).time }));
    } catch (caught) {
      setError(caught);
      setStatus('');
      // After the render that shows it, so the alert is there to receive the focus.
      window.setTimeout(() => errorRef.current?.focus(), 0);
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const draftLine =
    report?.status === 'draft'
      ? t('gameCapture.draftSavedAt', {
          date: formatCalendarDate(savedAtOf(report.updatedAt).date, locale),
          time: savedAtOf(report.updatedAt).time,
        })
      : report === null
        ? t('gameCapture.noDraft')
        : undefined;
  const tied = isTied(values);
  const canSubmit = revision !== undefined && !saving && sameCaptureValues(values, savedValues);

  const sendToReview = async (reportRevision: number) => {
    const response = await submitGameReport(apiClient, leagueId, tournamentId, game.id, {
      gameRevision: game.revision,
      reportRevision,
    });
    setConfirming(false);
    onSubmitted(response.report);
  };

  return (
    <Form noValidate onSubmit={(event) => void submit(event)}>
      {draftLine === undefined ? null : <p className="text-body-secondary">{draftLine}</p>}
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
      {tied ? (
        <fieldset className="mb-4" aria-describedby={`${tieId}-help${problems.tie ? ` ${tieId}-error` : ''}`}>
          <legend className="h4">{t('gameCapture.tie.legend')}</legend>
          <p id={`${tieId}-help`} className="mb-2">
            {t('gameCapture.tie.help')}
          </p>
          {problems.tie ? (
            <p id={`${tieId}-error`} className="text-danger fw-semibold mb-2">
              {t('gameCapture.tie.missing')}
            </p>
          ) : null}
          {(
            [
              ['home', game.home],
              ['away', game.away],
            ] as const
          ).map(([key, side]) => (
            <Form.Check
              key={key}
              type="radio"
              name={`${tieId}-winner`}
              id={`${tieId}-${key}`}
              className="capture-winner"
              checked={values.winnerEntryId === side.entryId}
              onChange={() => {
                change({ ...values, winnerEntryId: side.entryId });
              }}
              label={<span className="text-break">{t('gameCapture.tie.winner', { team: side.team.name })}</span>}
            />
          ))}
        </fieldset>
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
      {error === null ? null : (
        <div ref={errorRef} tabIndex={-1}>
          <ErrorAlert error={error}>
            {needsReload(error) ? (
              <ActionButton icon="refresh" className="mt-2" onClick={onReload}>
                {t('gameCapture.reload')}
              </ActionButton>
            ) : null}
          </ErrorAlert>
        </div>
      )}
      <p role="status" aria-live="polite" className="fw-semibold mb-2">
        {status}
      </p>
      <ActionButton type="submit" variant="primary" icon="check" className="w-100" disabled={saving}>
        {saving ? t('gameCapture.saving') : t('gameCapture.save')}
      </ActionButton>
      <ActionButton
        icon="next"
        className="w-100 mt-3"
        disabled={!canSubmit}
        aria-describedby={canSubmit ? undefined : submitHelpId}
        onClick={() => {
          setConfirming(true);
        }}
      >
        {t('gameCapture.submit.button')}
      </ActionButton>
      {canSubmit ? null : (
        <p id={submitHelpId} className="small text-body-secondary mt-1 mb-0">
          {t('gameCapture.submit.needsSave')}
        </p>
      )}
      {confirming && revision !== undefined ? (
        <SubmitReportDialog
          game={game}
          summary={summaryOfValues(savedValues, sides)}
          onSubmit={() => sendToReview(revision)}
          onClose={() => {
            setConfirming(false);
          }}
          onReload={onReload}
        />
      ) : null}
    </Form>
  );
}
