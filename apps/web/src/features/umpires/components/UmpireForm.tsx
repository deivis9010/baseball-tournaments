import { UMPIRE_LIMITS } from '@baseball-tournaments/contracts/baseball';
import { useEffect, useId, useRef, useState } from 'react';
import type { SubmitEvent } from 'react';
import Form from 'react-bootstrap/Form';

import { useTranslation } from '../../../core/i18n/use-translation';
import { ActionButton } from '../../../core/ui/ActionButton';
import { ErrorAlert } from '../../../core/ui/ErrorAlert';
import {
  checkUmpireForm,
  type UmpireFormProblems,
  type UmpireFormValues,
  umpireProblemsOf,
  umpireProblemText,
} from '../umpire-form';

export interface UmpireFormProps {
  /** `create` for a new umpire, `edit` for an existing one: only the heading changes. */
  mode: 'create' | 'edit';
  initialValues: UmpireFormValues;
  /**
   * Sends the checked values. A rejection is shown: a rule the API reports on the name next to it,
   * anything else (for example `UMPIRE_NAME_TAKEN`) above the form.
   */
  onSubmit: (values: UmpireFormValues) => Promise<void>;
  onCancel: () => void;
}

const NO_PROBLEMS: UmpireFormProblems = {};

/**
 * Create or edit form of an umpire: only the name (no phone, contact data or position). The limit of
 * the contracts is checked before sending and shown as help text linked to the field; a problem is
 * shown in text next to it, and the field receives the focus. Its heading receives the focus when it
 * opens.
 */
export function UmpireForm({ mode, initialValues, onSubmit, onCancel }: UmpireFormProps) {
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
  const nameRef = useRef<HTMLInputElement>(null);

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
    const checked = checkUmpireForm(values);
    setProblems(checked);
    if (checked.name !== undefined) {
      nameRef.current?.focus();
      return;
    }
    setError(null);
    submittingRef.current = true;
    setSubmitting(true);
    try {
      await onSubmit(values);
    } catch (caught: unknown) {
      const reported = umpireProblemsOf(caught);
      if (reported === undefined) {
        setError(caught);
      } else {
        setProblems(reported);
        nameRef.current?.focus();
      }
      // Only on failure: on success the parent closes the form.
      submittingRef.current = false;
      setSubmitting(false);
    }
  }

  const helpId = `${id}-name-help`;
  const errorId = `${id}-name-error`;
  const problemText = umpireProblemText(problems, t);
  const invalid = problemText !== undefined;

  return (
    <section aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`} ref={headingRef} tabIndex={-1}>
        {mode === 'create' ? t('umpires.form.createTitle') : t('umpires.form.editTitle')}
      </h2>
      {/* The summary receives the focus after a failed save; -1 keeps it out of the Tab order. */}
      <div ref={errorRef} tabIndex={-1}>
        {error !== null ? <ErrorAlert error={error} /> : null}
      </div>
      <Form noValidate onSubmit={(event) => void handleSubmit(event)}>
        <Form.Group className="mb-3" controlId={`${id}-name`}>
          <Form.Label>{t('umpires.form.name')}</Form.Label>
          <Form.Control
            ref={nameRef}
            name="name"
            size="lg"
            autoComplete="off"
            value={values.name}
            onChange={(event) => {
              setValues({ name: event.target.value });
            }}
            isInvalid={invalid}
            aria-invalid={invalid}
            aria-describedby={invalid ? `${errorId} ${helpId}` : helpId}
          />
          <Form.Text id={helpId}>{t('umpires.form.nameHelp', { max: UMPIRE_LIMITS.name.maxLength })}</Form.Text>
          <Form.Control.Feedback type="invalid" id={errorId}>
            {problemText}
          </Form.Control.Feedback>
        </Form.Group>
        <div className="action-group">
          <ActionButton type="submit" variant="primary" icon="check" disabled={submitting}>
            {submitting ? t('umpires.form.saving') : t('umpires.form.save')}
          </ActionButton>
          <ActionButton icon="close" type="button" onClick={onCancel} disabled={submitting}>
            {t('umpires.form.cancel')}
          </ActionButton>
        </div>
      </Form>
    </section>
  );
}
