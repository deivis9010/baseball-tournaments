import {
  BASEBALL_ERROR_CODES,
  GAME_LIMITS,
  GAME_STATUSES,
  type GameResponse,
  type GameVenue,
} from '@baseball-tournaments/contracts/baseball';
import { type RefObject, type SubmitEvent, useEffect, useId, useRef, useState } from 'react';
import Form from 'react-bootstrap/Form';
import Modal from 'react-bootstrap/Modal';

import { formatCalendarDate } from '../../../core/dates/calendar-date';
import { ApiError } from '../../../core/http/api-error';
import { useTranslation } from '../../../core/i18n/use-translation';
import { ActionButton } from '../../../core/ui/ActionButton';
import { ErrorAlert } from '../../../core/ui/ErrorAlert';
import { type GameDateRange, gameProblemsOf, gameProblemText } from '../game-form';
import {
  checkStatusChange,
  GAME_STATUS_FIELDS,
  type GameStatusField,
  type GameStatusProblems,
  type GameStatusTarget,
  type GameStatusValues,
  hasStatusProblems,
  statusValuesOf,
} from '../game-status';

export interface GameStatusDialogProps {
  game: GameResponse;
  /** The status the game moves to: `postponed`, `scheduled` (reschedule) or `cancelled`. */
  target: GameStatusTarget;
  /** The active venues of the league plus the game's own, for a reschedule. */
  venues: readonly GameVenue[];
  /** The tournament's dates: a reschedule must fall between them. */
  range: GameDateRange;
  /** Sends the checked values. A rejection is shown in the dialog; on success the page closes it. */
  onSubmit: (values: GameStatusValues) => Promise<void>;
  /** Closes without a change; the focus returns to the button that opened the dialog. */
  onClose: () => void;
  /** Reloads the games after the change was refused because the game on screen is out of date. */
  onReload: () => void;
}

/** Codes after which the game on screen is out of date: the dialog offers to reload instead of saving. */
const STALE_CODES: readonly string[] = [
  BASEBALL_ERROR_CODES.GAME_REVISION_CONFLICT,
  BASEBALL_ERROR_CODES.GAME_STATUS_TRANSITION_INVALID,
  BASEBALL_ERROR_CODES.GAME_CANCELLED,
  BASEBALL_ERROR_CODES.GAME_RESULT_LOCKED,
];

const NO_PROBLEMS: GameStatusProblems = {};

type FieldElement = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

/** Only the problems the dialog draws next to a field; any other field of an API error is a general error. */
function dialogProblemsOf(error: unknown): GameStatusProblems | undefined {
  const reported = gameProblemsOf(error);
  if (reported === undefined) return undefined;
  const problems: GameStatusProblems = Object.fromEntries(
    GAME_STATUS_FIELDS.flatMap((field) => (reported[field] === undefined ? [] : [[field, reported[field]]])),
  );
  return hasStatusProblems(problems) ? problems : undefined;
}

/**
 * The confirmation of a status change in a modal dialog (react-bootstrap `Modal`: labelled by its
 * title, the focus stays inside while it is open, Esc or "Volver" close it and the focus returns to the
 * button that opened it). It names the game, says what the change means (postponing leaves the date to
 * be defined, cancelling is final) and always asks for the reason, whose help warns not to write personal
 * data since every member of the league reads it. A reschedule also asks the new date and time and
 * offers the venue, the game's own preselected. A problem is shown in text next to its field, which
 * receives the focus; when someone else changed the game meanwhile it says so and offers "Recargar".
 */
export function GameStatusDialog({ game, target, venues, range, onSubmit, onClose, onReload }: GameStatusDialogProps) {
  const { t, locale } = useTranslation();
  const [values, setValues] = useState<GameStatusValues>(() => statusValuesOf(game));
  const [problems, setProblems] = useState(NO_PROBLEMS);
  const [error, setError] = useState<unknown>(null);
  const [submitting, setSubmitting] = useState(false);
  const submittingRef = useRef(false);
  const id = useId();
  const errorRef = useRef<HTMLDivElement>(null);
  const dateRef = useRef<HTMLInputElement>(null);
  const timeRef = useRef<HTMLInputElement>(null);
  const venueRef = useRef<HTMLSelectElement>(null);
  const reasonRef = useRef<HTMLTextAreaElement>(null);
  const rescheduling = target === GAME_STATUSES.SCHEDULED;
  const cancelling = target === GAME_STATUSES.CANCELLED;
  const stale = error instanceof ApiError && STALE_CODES.includes(error.code);

  useEffect(() => {
    if (error !== null) {
      errorRef.current?.focus();
    }
  }, [error]);

  function focusFirstProblem(found: GameStatusProblems) {
    const refs: Readonly<Record<GameStatusField, RefObject<FieldElement | null>>> = {
      startDate: dateRef,
      startTime: timeRef,
      venueId: venueRef,
      reason: reasonRef,
    };
    const first = GAME_STATUS_FIELDS.find((field) => found[field] !== undefined);
    if (first !== undefined) {
      refs[first].current?.focus();
    }
  }

  function change(field: GameStatusField, value: string) {
    setValues((current) => ({ ...current, [field]: value }));
    setProblems((current) => ({ ...current, [field]: undefined }));
  }

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submittingRef.current) {
      return;
    }
    const checked = checkStatusChange(values, target, range);
    setProblems(checked);
    if (hasStatusProblems(checked)) {
      focusFirstProblem(checked);
      return;
    }
    setError(null);
    submittingRef.current = true;
    setSubmitting(true);
    try {
      await onSubmit(values);
    } catch (caught: unknown) {
      const reported = dialogProblemsOf(caught);
      if (reported === undefined) {
        setError(caught);
      } else {
        setProblems(reported);
        focusFirstProblem(reported);
      }
      submittingRef.current = false;
      setSubmitting(false);
    }
  }

  function fieldProps(field: GameStatusField) {
    // A missing reason here is about the status change, not about an edited field as in the game form.
    const text =
      field === 'reason' && problems.reason === 'required'
        ? t('games.statusChange.reasonRequired')
        : gameProblemText(problems, field, range, t, locale);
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

  const date = fieldProps('startDate');
  const time = fieldProps('startTime');
  const venue = fieldProps('venueId');
  const reason = fieldProps('reason');
  const titleId = `${id}-title`;

  return (
    <Modal
      show
      onHide={onClose}
      aria-labelledby={titleId}
      animation={false}
      backdrop={submitting ? 'static' : true}
      keyboard={!submitting}
      centered
    >
      <Form noValidate onSubmit={(event) => void handleSubmit(event)}>
        <Modal.Header closeButton={!submitting} closeLabel={t('games.statusChange.close')}>
          <Modal.Title id={titleId} as="h2" className="h4">
            {t(`games.statusChange.${target}.title`)}
          </Modal.Title>
        </Modal.Header>
        <Modal.Body>
          <p className="fw-semibold mb-1">
            {t('games.statusChange.game', { home: game.home.team.name, away: game.away.team.name })}
          </p>
          <p className="text-body-secondary">
            {t('games.statusChange.when', {
              date: formatCalendarDate(game.startDate, locale),
              time: game.startTime,
              venue: game.venue.name,
            })}
          </p>
          <p className={cancelling ? 'fw-semibold' : undefined}>{t(`games.statusChange.${target}.explain`)}</p>
          {/* The summary receives the focus after a failed save; -1 keeps it out of the Tab order. */}
          <div ref={errorRef} tabIndex={-1}>
            {error === null ? null : <ErrorAlert error={error} />}
          </div>
          {rescheduling ? (
            <>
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
                  {venues.map((option) => (
                    <option key={option.id} value={option.id}>
                      {option.name}
                    </option>
                  ))}
                </Form.Select>
                <Form.Control.Feedback type="invalid" id={venue.errorId}>
                  {venue.text}
                </Form.Control.Feedback>
                <Form.Text id={venue.helpId}>{t('games.statusChange.venueHelp')}</Form.Text>
              </Form.Group>
            </>
          ) : null}
          <Form.Group controlId={`${id}-reason`}>
            <Form.Label>{t('games.statusChange.reason')}</Form.Label>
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
              {t('games.statusChange.reasonHelp', { max: GAME_LIMITS.reason.maxLength })}
            </Form.Text>
          </Form.Group>
        </Modal.Body>
        <Modal.Footer>
          <div className="action-group w-100">
            {stale ? (
              <ActionButton icon="refresh" variant="primary" onClick={onReload}>
                {t('games.form.reload')}
              </ActionButton>
            ) : (
              <ActionButton
                type="submit"
                variant={cancelling ? 'danger' : 'primary'}
                icon={cancelling ? 'close' : 'check'}
                disabled={submitting}
              >
                {submitting ? t('games.statusChange.saving') : t(`games.statusChange.${target}.confirm`)}
              </ActionButton>
            )}
            <ActionButton icon="previous" type="button" onClick={onClose} disabled={submitting}>
              {t('games.statusChange.back')}
            </ActionButton>
          </div>
        </Modal.Footer>
      </Form>
    </Modal>
  );
}
