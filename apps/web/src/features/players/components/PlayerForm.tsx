import { PLAYER_LIMITS } from '@baseball-tournaments/contracts/baseball';
import { useEffect, useId, useRef, useState } from 'react';
import type { SubmitEvent } from 'react';
import Form from 'react-bootstrap/Form';

import type { TranslationKey } from '../../../core/i18n/types';
import { useTranslation } from '../../../core/i18n/use-translation';
import { ActionButton } from '../../../core/ui/ActionButton';
import { ErrorAlert } from '../../../core/ui/ErrorAlert';
import {
  checkPlayerForm,
  firstPlayerProblemField,
  HANDEDNESS_OPTIONS,
  isHandednessValue,
  PLAYER_NAME_FIELDS,
  type PlayerFormProblems,
  type PlayerFormValues,
  type PlayerNameField,
  playerProblemsOf,
  playerProblemText,
} from '../player-form';
import { HANDEDNESS_TEXTS } from '../player-labels';

export interface PlayerFormProps {
  /** `create` for a new player, `edit` for an existing one: only the heading changes. */
  mode: 'create' | 'edit';
  initialValues: PlayerFormValues;
  /**
   * Sends the checked values. A rejection is shown and the typed values stay: rules the API reports on
   * a name next to it, anything else (for example `PLAYER_REVISION_CONFLICT`) above the form.
   */
  onSubmit: (values: PlayerFormValues) => Promise<void>;
  onCancel: () => void;
}

const NO_PROBLEMS: PlayerFormProblems = {};

const NAME_LABELS: Readonly<Record<PlayerNameField, TranslationKey>> = {
  firstName: 'players.form.firstName',
  lastName: 'players.form.lastName',
};

const SIDE_FIELDS = ['bats', 'throws'] as const;

const SIDE_LABELS: Readonly<Record<(typeof SIDE_FIELDS)[number], TranslationKey>> = {
  bats: 'players.form.bats',
  throws: 'players.form.throws',
};

/**
 * Create or edit form of a player: both names and the optional sides. The rules of the contracts are
 * checked before sending; a problem is shown in text next to its field, which receives the focus. Its
 * heading receives the focus when it opens.
 */
export function PlayerForm({ mode, initialValues, onSubmit, onCancel }: PlayerFormProps) {
  const { t } = useTranslation();
  const [values, setValues] = useState(initialValues);
  const [problems, setProblems] = useState(NO_PROBLEMS);
  const [error, setError] = useState<unknown>(null);
  const [submitting, setSubmitting] = useState(false);
  // State updates only show on the next render; the ref stops a second fast click at once.
  const submittingRef = useRef(false);

  const id = useId();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const errorRef = useRef<HTMLDivElement>(null);
  const firstNameRef = useRef<HTMLInputElement>(null);
  const lastNameRef = useRef<HTMLInputElement>(null);
  const nameRefs = { firstName: firstNameRef, lastName: lastNameRef };

  useEffect(() => {
    headingRef.current?.focus();
  }, []);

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
    const checked = checkPlayerForm(values);
    setProblems(checked);
    const first = firstPlayerProblemField(checked);
    if (first !== undefined) {
      nameRefs[first].current?.focus();
      return;
    }
    setError(null);
    submittingRef.current = true;
    setSubmitting(true);
    try {
      await onSubmit(values);
    } catch (caught: unknown) {
      const reported = playerProblemsOf(caught);
      const field = reported === undefined ? undefined : firstPlayerProblemField(reported);
      if (reported === undefined || field === undefined) {
        setError(caught);
      } else {
        setProblems(reported);
        nameRefs[field].current?.focus();
      }
      // Only on failure: on success the parent closes the form.
      submittingRef.current = false;
      setSubmitting(false);
    }
  }

  function update(changed: Partial<PlayerFormValues>) {
    setValues((current) => ({ ...current, ...changed }));
  }

  return (
    <section aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`} ref={headingRef} tabIndex={-1}>
        {mode === 'create' ? t('players.form.createTitle') : t('players.form.editTitle')}
      </h2>
      {/* The summary receives the focus after a failed save; -1 keeps it out of the Tab order. */}
      <div ref={errorRef} tabIndex={-1}>
        {error !== null ? <ErrorAlert error={error} /> : null}
      </div>
      <Form noValidate onSubmit={(event) => void handleSubmit(event)}>
        {PLAYER_NAME_FIELDS.map((field) => {
          const text = playerProblemText(field, problems, t);
          const invalid = text !== undefined;
          const helpId = `${id}-${field}-help`;
          const errorId = `${id}-${field}-error`;
          return (
            <Form.Group key={field} className="mb-3" controlId={`${id}-${field}`}>
              <Form.Label>{t(NAME_LABELS[field])}</Form.Label>
              <Form.Control
                ref={nameRefs[field]}
                name={field}
                size="lg"
                autoComplete="off"
                autoCapitalize="words"
                value={values[field]}
                onChange={(event) => {
                  update({ [field]: event.target.value });
                }}
                isInvalid={invalid}
                aria-invalid={invalid}
                aria-describedby={invalid ? `${errorId} ${helpId}` : helpId}
              />
              <Form.Text id={helpId}>{t('players.form.nameHelp', { max: PLAYER_LIMITS[field].maxLength })}</Form.Text>
              <Form.Control.Feedback type="invalid" id={errorId}>
                {text}
              </Form.Control.Feedback>
            </Form.Group>
          );
        })}
        {SIDE_FIELDS.map((field) => (
          <Form.Group key={field} className="mb-3" controlId={`${id}-${field}`}>
            <Form.Label>{t(SIDE_LABELS[field])}</Form.Label>
            <Form.Select
              name={field}
              size="lg"
              value={values[field]}
              onChange={(event) => {
                if (isHandednessValue(event.target.value)) {
                  update({ [field]: event.target.value });
                }
              }}
            >
              {HANDEDNESS_OPTIONS.map((option) => (
                <option key={option} value={option}>
                  {option === '' ? t('players.unknown') : t(HANDEDNESS_TEXTS[option])}
                </option>
              ))}
            </Form.Select>
          </Form.Group>
        ))}
        <div className="action-group">
          <ActionButton type="submit" variant="primary" icon="check" disabled={submitting}>
            {submitting ? t('players.form.saving') : t('players.form.save')}
          </ActionButton>
          <ActionButton icon="close" type="button" onClick={onCancel} disabled={submitting}>
            {t('players.form.cancel')}
          </ActionButton>
        </div>
      </Form>
    </section>
  );
}
