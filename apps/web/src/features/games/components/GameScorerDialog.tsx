import { BASEBALL_ERROR_CODES, type GameResponse, type ScorerResponse } from '@baseball-tournaments/contracts/baseball';
import { type SubmitEvent, useEffect, useId, useRef, useState } from 'react';
import Form from 'react-bootstrap/Form';
import Modal from 'react-bootstrap/Modal';

import { formatCalendarDate } from '../../../core/dates/calendar-date';
import { ApiError } from '../../../core/http/api-error';
import { useTranslation } from '../../../core/i18n/use-translation';
import { ActionButton } from '../../../core/ui/ActionButton';
import { ErrorAlert } from '../../../core/ui/ErrorAlert';
import { scorerOptionsOf } from '../game-form';

export interface GameScorerDialogProps {
  /** A `returned` game: the only change it takes is a new scorer. */
  game: GameResponse;
  /** The active scorers of the league, in the order to show; the game's own is added, marked, if it is no longer one. */
  scorers: readonly ScorerResponse[];
  /** Sends the chosen scorer. A rejection is shown in the dialog; on success the page closes it. */
  onSubmit: (scorerId: string) => Promise<void>;
  /** Closes without a change; the focus returns to the button that opened the dialog. */
  onClose: () => void;
  /** Reloads the games after the change was refused because the game on screen is out of date. */
  onReload: () => void;
}

/** Codes after which the game on screen is out of date: the dialog offers to reload instead of saving. */
const STALE_CODES: readonly string[] = [
  BASEBALL_ERROR_CODES.GAME_REVISION_CONFLICT,
  BASEBALL_ERROR_CODES.GAME_CANCELLED,
  BASEBALL_ERROR_CODES.GAME_RESULT_LOCKED,
];

/**
 * The board's change of the scorer of a returned game, in a modal dialog (react-bootstrap `Modal`:
 * labelled by its title, the focus stays inside while it is open, Esc or "Volver" close it and the focus
 * returns to the button that opened it). A returned game waits for its scorer to send the result again;
 * when that scorer can no longer do it, the board chooses another one, who continues the saved draft. It
 * offers the league's active scorers (the current one preselected, marked if it is no longer a scorer)
 * and no "Sin anotador": the game needs someone to resubmit it. No reason: the change is not kept in the
 * history. Choosing the same scorer closes without sending. When someone else changed the game meanwhile
 * it says so and offers "Recargar".
 */
export function GameScorerDialog({ game, scorers, onSubmit, onClose, onReload }: GameScorerDialogProps) {
  const { t, locale } = useTranslation();
  const current = game.scorer?.userId ?? '';
  const [scorerId, setScorerId] = useState(current);
  const [missing, setMissing] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [submitting, setSubmitting] = useState(false);
  const submittingRef = useRef(false);
  const id = useId();
  const errorRef = useRef<HTMLDivElement>(null);
  const selectRef = useRef<HTMLSelectElement>(null);
  const stale = error instanceof ApiError && STALE_CODES.includes(error.code);
  const options = scorerOptionsOf(scorers, game);

  useEffect(() => {
    if (error !== null) {
      errorRef.current?.focus();
    }
  }, [error]);

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submittingRef.current) {
      return;
    }
    if (scorerId === '') {
      setMissing(true);
      selectRef.current?.focus();
      return;
    }
    if (scorerId === current) {
      // Nothing changed: nothing to send.
      onClose();
      return;
    }
    setError(null);
    submittingRef.current = true;
    setSubmitting(true);
    try {
      await onSubmit(scorerId);
    } catch (caught: unknown) {
      setError(caught);
      submittingRef.current = false;
      setSubmitting(false);
    }
  }

  const titleId = `${id}-title`;
  const helpId = `${id}-scorerId-help`;
  const errorId = `${id}-scorerId-error`;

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
        <Modal.Header closeButton={!submitting} closeLabel={t('games.scorerChange.close')}>
          <Modal.Title id={titleId} as="h2" className="h4">
            {t('games.scorerChange.title')}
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
          <p>{t('games.scorerChange.explain')}</p>
          {/* The summary receives the focus after a failed save; -1 keeps it out of the Tab order. */}
          <div ref={errorRef} tabIndex={-1}>
            {error === null ? null : <ErrorAlert error={error} />}
          </div>
          <Form.Group controlId={`${id}-scorerId`}>
            <Form.Label>{t('games.form.scorer')}</Form.Label>
            <Form.Select
              ref={selectRef}
              size="lg"
              isInvalid={missing}
              aria-invalid={missing}
              aria-describedby={missing ? `${errorId} ${helpId}` : helpId}
              value={scorerId}
              onChange={(event) => {
                setScorerId(event.target.value);
                setMissing(false);
              }}
            >
              {current === '' ? <option value="">{t('games.scorerChange.choose')}</option> : null}
              {options.map((option) => {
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
            <Form.Control.Feedback type="invalid" id={errorId}>
              {missing ? t('games.scorerChange.required') : undefined}
            </Form.Control.Feedback>
            <Form.Text id={helpId}>{t('games.scorerChange.help')}</Form.Text>
          </Form.Group>
        </Modal.Body>
        <Modal.Footer>
          <div className="action-group w-100">
            {stale ? (
              <ActionButton icon="refresh" variant="primary" onClick={onReload}>
                {t('games.form.reload')}
              </ActionButton>
            ) : (
              <ActionButton type="submit" variant="primary" icon="check" disabled={submitting}>
                {submitting ? t('games.statusChange.saving') : t('games.scorerChange.confirm')}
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
