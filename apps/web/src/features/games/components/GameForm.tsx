import {
  BASEBALL_ERROR_CODES,
  GAME_LIMITS,
  type GameConflictDetails,
  type GameResponse,
  type GameUmpire,
  type GameVenue,
  type ScorerResponse,
  type TeamEntryResponse,
} from '@baseball-tournaments/contracts/baseball';
import { useEffect, useId, useRef, useState } from 'react';
import type { RefObject, SubmitEvent } from 'react';
import Form from 'react-bootstrap/Form';
import { Link } from 'react-router';

import { formatCalendarDate } from '../../../core/dates/calendar-date';
import { ApiError } from '../../../core/http/api-error';
import { useTranslation } from '../../../core/i18n/use-translation';
import { ActionButton } from '../../../core/ui/ActionButton';
import { ErrorAlert } from '../../../core/ui/ErrorAlert';
import {
  checkGameForm,
  EMPTY_GAME_FORM,
  gameConflictOf,
  gameFormValuesOf,
  GAME_FORM_FIELDS,
  type GameDateRange,
  type GameFormField,
  type GameFormProblems,
  type GameFormValues,
  gameProblemsOf,
  gameProblemText,
  hasGameProblems,
  toggleUmpire,
} from '../game-form';

export interface GameFormProps {
  /** The team entries of the tournament, in the order to show. */
  entries: readonly TeamEntryResponse[];
  /** The active venues of the league (plus, when editing, the game's own), in the order to show. */
  venues: readonly GameVenue[];
  /**
   * The active umpires of the league, in the order to show. When editing, the game's umpires that are
   * not among them (deactivated since) are added, marked inactive, so they can stay or be removed.
   */
  umpires: readonly GameUmpire[];
  /**
   * The active scorers of the league, in the order to show (only the board loads them). When editing, the
   * game's scorer that is not among them (no longer a scorer) is added, marked, so it can stay or change.
   */
  scorers: readonly ScorerResponse[];
  /** The tournament's dates: the game date must be between them. */
  range: GameDateRange;
  /**
   * Sends the checked values. A rejection is shown: a field the API reports next to it, anything else
   * (for example `GAME_DATE_OUTSIDE_TOURNAMENT` or `VENUE_INACTIVE`) above the form.
   */
  onSubmit: (values: GameFormValues) => Promise<void>;
  onCancel: () => void;
  /**
   * Where the "View game" link of a double booking (`GAME_TEAM_BUSY`, `GAME_VENUE_BUSY`) leads: the list of
   * the clashing game's tournament, at the game. Without the clashing game in the error, no link.
   */
  conflictPath: (conflict: GameConflictDetails) => string;
  /**
   * The game to edit: the form opens with its values and asks for the reason of the change. Absent for a
   * new game.
   */
  original?: GameResponse;
  /** Reloads the games after the edit was refused because the game on screen is out of date. */
  onReload?: () => void;
}

/** Codes after which the game on screen is out of date: the edit form offers to reload instead of saving. */
const STALE_CODES: readonly string[] = [
  BASEBALL_ERROR_CODES.GAME_REVISION_CONFLICT,
  BASEBALL_ERROR_CODES.GAME_CANCELLED,
  BASEBALL_ERROR_CODES.GAME_RESULT_LOCKED,
];

const NO_PROBLEMS: GameFormProblems = {};

/** An umpire the picker offers; `inactive` for one the game keeps although it was deactivated. */
interface UmpireOption extends GameUmpire {
  readonly inactive: boolean;
}

/** The active umpires, then the edited game's umpires that are no longer among them. */
function umpireOptionsOf(active: readonly GameUmpire[], original: GameResponse | undefined): UmpireOption[] {
  const activeIds = new Set(active.map(({ id }) => id));
  const kept = (original?.umpires ?? []).filter(({ id }) => !activeIds.has(id));
  return [
    ...active.map((umpire) => ({ id: umpire.id, name: umpire.name, inactive: false })),
    ...kept.map((umpire) => ({ id: umpire.id, name: umpire.name, inactive: true })),
  ];
}

/** A scorer the select offers; `stale` for the game's scorer that is no longer an active scorer. */
interface ScorerOption extends ScorerResponse {
  readonly stale: boolean;
}

/** The active scorers, then the edited game's scorer when it is no longer among them. */
function scorerOptionsOf(active: readonly ScorerResponse[], original: GameResponse | undefined): ScorerOption[] {
  const options = active.map((scorer) => ({ ...scorer, stale: false }));
  const kept = original?.scorer;
  return kept === undefined || active.some(({ userId }) => userId === kept.userId)
    ? options
    : [...options, { ...kept, stale: true }];
}

type FieldElement = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

/**
 * Form to schedule a game: home and away teams (the team chosen on one side is disabled on the other),
 * the league date (`type="date"`, limited to the tournament) and time (`type="time"`), and an active
 * venue, and optionally up to `GAME_LIMITS.umpires.maxItems` umpires, chosen with checkboxes (so none is
 * chosen twice; once the limit is reached the others are disabled), and optionally one of the league's
 * scorers (name and email; "Sin anotador" by default). The rules are checked before sending; a problem is shown in text next to its field and the
 * first field with a problem receives the focus. Without two teams or an active venue it says why and
 * offers only "cancel". Its heading receives the focus when it opens; a second fast click does not send
 * twice. A double booking says which rule it breaks and, when the API names the clashing game, links to it
 * inside the alert (the alert keeps the focus; the link is the next stop of the Tab order).
 *
 * With `original` it edits that game: prefilled, plus a reason (required once the start, the venue or a
 * team changes, never for the umpires alone; the API checks it again) whose help warns not to write personal data, since every
 * member of the league reads it. When someone else changed or cancelled the game meanwhile it says so
 * and offers "Recargar" instead of saving.
 */
export function GameForm({
  entries,
  venues,
  umpires,
  scorers,
  range,
  onSubmit,
  onCancel,
  conflictPath,
  original,
  onReload,
}: GameFormProps) {
  const { t, locale } = useTranslation();
  const editing = original !== undefined;
  const [values, setValues] = useState<GameFormValues>(() =>
    original === undefined ? EMPTY_GAME_FORM : gameFormValuesOf(original),
  );
  const [problems, setProblems] = useState(NO_PROBLEMS);
  const [error, setError] = useState<unknown>(null);
  const [submitting, setSubmitting] = useState(false);
  // State updates only show on the next render; the ref stops a second fast click at once.
  const submittingRef = useRef(false);

  const id = useId();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const errorRef = useRef<HTMLDivElement>(null);
  const homeRef = useRef<HTMLSelectElement>(null);
  const awayRef = useRef<HTMLSelectElement>(null);
  const dateRef = useRef<HTMLInputElement>(null);
  const timeRef = useRef<HTMLInputElement>(null);
  const venueRef = useRef<HTMLSelectElement>(null);
  const reasonRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    headingRef.current?.focus();
  }, []);

  useEffect(() => {
    if (error !== null) {
      errorRef.current?.focus();
    }
  }, [error]);

  function focusFirstProblem(found: GameFormProblems) {
    const refs: Readonly<Record<GameFormField, RefObject<FieldElement | null>>> = {
      homeEntryId: homeRef,
      awayEntryId: awayRef,
      startDate: dateRef,
      startTime: timeRef,
      venueId: venueRef,
      reason: reasonRef,
    };
    const first = GAME_FORM_FIELDS.find((field) => found[field] !== undefined);
    if (first !== undefined) {
      refs[first].current?.focus();
    }
  }

  function changeUmpire(umpireId: string, checked: boolean) {
    setValues((current) => ({ ...current, umpireIds: toggleUmpire(current.umpireIds, umpireId, checked) }));
  }

  function changeScorer(scorerId: string) {
    setValues((current) => ({ ...current, scorerId }));
  }

  function change(field: GameFormField, value: string) {
    setValues((current) => ({ ...current, [field]: value }));
    setProblems((current) => ({ ...current, [field]: undefined }));
  }

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submittingRef.current) {
      return;
    }
    const checked = checkGameForm(values, range, original);
    setProblems(checked);
    if (hasGameProblems(checked)) {
      focusFirstProblem(checked);
      return;
    }
    setError(null);
    submittingRef.current = true;
    setSubmitting(true);
    try {
      await onSubmit(values);
    } catch (caught: unknown) {
      const reported = gameProblemsOf(caught);
      if (reported === undefined) {
        setError(caught);
      } else {
        setProblems(reported);
        focusFirstProblem(reported);
      }
      // Only on failure: on success the parent closes the form.
      submittingRef.current = false;
      setSubmitting(false);
    }
  }

  /** The id, invalid state and description of a field, with its help text and its problem. */
  function fieldProps(field: GameFormField) {
    const text = gameProblemText(problems, field, range, t, locale);
    const helpId = `${id}-${field}-help`;
    const errorId = `${id}-${field}-error`;
    return {
      text,
      helpId,
      errorId,
      control: {
        size: 'lg' as const,
        isInvalid: text !== undefined,
        'aria-invalid': text !== undefined,
        'aria-describedby': text === undefined ? helpId : `${errorId} ${helpId}`,
      },
    };
  }

  function teamSelect(
    field: 'homeEntryId' | 'awayEntryId',
    label: string,
    otherId: string,
    ref: RefObject<HTMLSelectElement | null>,
  ) {
    const props = fieldProps(field);
    return (
      <Form.Group className="mb-3" controlId={`${id}-${field}`}>
        <Form.Label>{label}</Form.Label>
        <Form.Select
          {...props.control}
          ref={ref}
          value={values[field]}
          onChange={(event) => {
            change(field, event.target.value);
          }}
        >
          <option value="">{t('games.form.chooseTeam')}</option>
          {entries.map((entry) => (
            <option key={entry.id} value={entry.id} disabled={entry.id === otherId}>
              {entry.team.name}
            </option>
          ))}
        </Form.Select>
        <Form.Control.Feedback type="invalid" id={props.errorId}>
          {props.text}
        </Form.Control.Feedback>
        <Form.Text id={props.helpId}>{t('games.form.teamsHelp')}</Form.Text>
      </Form.Group>
    );
  }

  // An edited game already has its two teams and its venue among the options.
  const blocker = editing
    ? undefined
    : entries.length < 2
      ? t('games.form.notEnoughTeams')
      : venues.length === 0
        ? t('games.form.noVenues')
        : undefined;
  const date = fieldProps('startDate');
  const time = fieldProps('startTime');
  const venue = fieldProps('venueId');
  const reason = fieldProps('reason');
  const umpireOptions = umpireOptionsOf(umpires, original);
  const umpiresFull = values.umpireIds.length >= GAME_LIMITS.umpires.maxItems;
  const umpiresHelpId = `${id}-umpires-help`;
  const scorerOptions = scorerOptionsOf(scorers, original);
  const scorerHelpId = `${id}-scorerId-help`;
  const conflict = gameConflictOf(error);
  const stale = editing && error instanceof ApiError && STALE_CODES.includes(error.code);

  return (
    <section aria-labelledby={`${id}-title`} className="mb-4">
      <h2 id={`${id}-title`} ref={headingRef} tabIndex={-1}>
        {editing ? t('games.form.editTitle') : t('games.form.title')}
      </h2>
      {/* The summary receives the focus after a failed save; -1 keeps it out of the Tab order. */}
      <div ref={errorRef} tabIndex={-1}>
        {error !== null ? (
          <ErrorAlert error={error}>
            {conflict === undefined ? null : (
              <p className="mb-0 mt-2">
                <Link to={conflictPath(conflict)} className="alert-link d-inline-block py-2">
                  {t('games.form.viewConflict')}
                </Link>
              </p>
            )}
          </ErrorAlert>
        ) : null}
      </div>
      {blocker === undefined ? (
        <Form noValidate onSubmit={(event) => void handleSubmit(event)}>
          {teamSelect('homeEntryId', t('games.form.home'), values.awayEntryId, homeRef)}
          {teamSelect('awayEntryId', t('games.form.away'), values.homeEntryId, awayRef)}
          <Form.Group className="mb-3" controlId={`${id}-startDate`}>
            <Form.Label>{t('games.form.date')}</Form.Label>
            <Form.Control
              {...date.control}
              ref={dateRef}
              type="date"
              min={range.startsOn}
              max={range.endsOn}
              value={values.startDate}
              onChange={(event) => {
                change('startDate', event.target.value);
              }}
            />
            <Form.Control.Feedback type="invalid" id={date.errorId}>
              {date.text}
            </Form.Control.Feedback>
            <Form.Text id={date.helpId}>
              {t('games.form.dateHelp', {
                startsOn: formatCalendarDate(range.startsOn, locale),
                endsOn: formatCalendarDate(range.endsOn, locale),
              })}
            </Form.Text>
          </Form.Group>
          <Form.Group className="mb-3" controlId={`${id}-startTime`}>
            <Form.Label>{t('games.form.time')}</Form.Label>
            <Form.Control
              {...time.control}
              ref={timeRef}
              type="time"
              value={values.startTime}
              onChange={(event) => {
                change('startTime', event.target.value);
              }}
            />
            <Form.Control.Feedback type="invalid" id={time.errorId}>
              {time.text}
            </Form.Control.Feedback>
            <Form.Text id={time.helpId}>{t('games.form.timeHelp')}</Form.Text>
          </Form.Group>
          <Form.Group className="mb-3" controlId={`${id}-venueId`}>
            <Form.Label>{t('games.form.venue')}</Form.Label>
            <Form.Select
              {...venue.control}
              ref={venueRef}
              value={values.venueId}
              onChange={(event) => {
                change('venueId', event.target.value);
              }}
            >
              <option value="">{t('games.form.chooseVenue')}</option>
              {venues.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.name}
                </option>
              ))}
            </Form.Select>
            <Form.Control.Feedback type="invalid" id={venue.errorId}>
              {venue.text}
            </Form.Control.Feedback>
            <Form.Text id={venue.helpId}>{t('games.form.venueHelp')}</Form.Text>
          </Form.Group>
          <fieldset className="mb-3" aria-describedby={umpiresHelpId}>
            <legend className="form-label fs-6 mb-1">{t('games.form.umpires')}</legend>
            {umpireOptions.length === 0 ? (
              <p className="mb-1">{t('games.form.noUmpires')}</p>
            ) : (
              umpireOptions.map((option) => {
                const checked = values.umpireIds.includes(option.id);
                return (
                  <Form.Check
                    key={option.id}
                    type="checkbox"
                    id={`${id}-umpire-${option.id}`}
                    className="game-umpire-check"
                    checked={checked}
                    disabled={!checked && umpiresFull}
                    onChange={(event) => {
                      changeUmpire(option.id, event.target.checked);
                    }}
                    label={
                      <>
                        <span className="text-break">{option.name}</span>
                        {option.inactive ? (
                          <span className="d-block small fw-semibold">{t('games.form.umpireInactive')}</span>
                        ) : null}
                      </>
                    }
                  />
                );
              })
            )}
            <Form.Text id={umpiresHelpId}>
              {t('games.form.umpiresHelp', {
                count: values.umpireIds.length,
                max: GAME_LIMITS.umpires.maxItems,
              })}
            </Form.Text>
          </fieldset>
          <Form.Group className="mb-3" controlId={`${id}-scorerId`}>
            <Form.Label>{t('games.form.scorer')}</Form.Label>
            <Form.Select
              size="lg"
              aria-describedby={scorerHelpId}
              value={values.scorerId}
              onChange={(event) => {
                changeScorer(event.target.value);
              }}
            >
              <option value="">{t('games.form.noScorer')}</option>
              {scorerOptions.map((option) => {
                const label =
                  option.displayName === undefined
                    ? option.email
                    : t('games.form.scorerOption', { name: option.displayName, email: option.email });
                return (
                  <option key={option.userId} value={option.userId}>
                    {option.stale ? t('games.form.scorerStale', { label }) : label}
                  </option>
                );
              })}
            </Form.Select>
            <Form.Text id={scorerHelpId}>{t('games.form.scorerHelp')}</Form.Text>
          </Form.Group>
          {editing ? (
            <Form.Group className="mb-3" controlId={`${id}-reason`}>
              <Form.Label>{t('games.form.reason')}</Form.Label>
              <Form.Control
                {...reason.control}
                ref={reasonRef}
                as="textarea"
                rows={3}
                value={values.reason}
                onChange={(event) => {
                  change('reason', event.target.value);
                }}
              />
              <Form.Control.Feedback type="invalid" id={reason.errorId}>
                {reason.text}
              </Form.Control.Feedback>
              <Form.Text id={reason.helpId}>
                {t('games.form.reasonHelp', { max: GAME_LIMITS.reason.maxLength })}
              </Form.Text>
            </Form.Group>
          ) : null}
          <div className="action-group">
            {stale && onReload !== undefined ? (
              <ActionButton icon="refresh" variant="primary" onClick={onReload}>
                {t('games.form.reload')}
              </ActionButton>
            ) : (
              <ActionButton type="submit" variant="primary" icon="check" disabled={submitting}>
                {submitting
                  ? t(editing ? 'games.form.editSaving' : 'games.form.saving')
                  : t(editing ? 'games.form.editSave' : 'games.form.save')}
              </ActionButton>
            )}
            <ActionButton icon="close" type="button" onClick={onCancel} disabled={submitting}>
              {t('games.form.cancel')}
            </ActionButton>
          </div>
        </Form>
      ) : (
        <>
          <p>{blocker}</p>
          <ActionButton icon="close" type="button" onClick={onCancel}>
            {t('games.form.cancel')}
          </ActionButton>
        </>
      )}
    </section>
  );
}
