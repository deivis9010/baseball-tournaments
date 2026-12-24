import { useEffect, useId, useRef, useState } from 'react';
import type { SubmitEvent } from 'react';
import Form from 'react-bootstrap/Form';

import { useTranslation } from '../../../core/i18n/use-translation';
import { ActionButton } from '../../../core/ui/ActionButton';
import { ManagerErrorAlert } from './ManagerErrorAlert';

/** A light check before sending; the API decides whether an account has this email. */
const EMAIL_SHAPE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

type Problem = 'required' | 'invalid' | null;

export interface AssignManagerFormProps {
  /** Assigns the account with the email. A rejection (for example `USER_NOT_FOUND`) is shown above the form. */
  onSubmit: (email: string) => Promise<void>;
  onCancel: () => void;
}

/**
 * Form to assign a manager to a team: the email of an existing account. Its heading receives the focus
 * when it opens; a problem with the field focuses the field, a rejection focuses the message above the
 * form, which keeps the email so it can be fixed. A second fast click does not send twice.
 */
export function AssignManagerForm({ onSubmit, onCancel }: AssignManagerFormProps) {
  const { t } = useTranslation();
  const [email, setEmail] = useState('');
  const [problem, setProblem] = useState<Problem>(null);
  const [error, setError] = useState<unknown>(null);
  const [submitting, setSubmitting] = useState(false);
  // State updates only show on the next render; the ref stops a second fast click at once.
  const submittingRef = useRef(false);

  const id = useId();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const errorRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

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
    const value = email.trim();
    const found: Problem = value === '' ? 'required' : EMAIL_SHAPE.test(value) ? null : 'invalid';
    setProblem(found);
    if (found !== null) {
      inputRef.current?.focus();
      return;
    }
    setError(null);
    submittingRef.current = true;
    setSubmitting(true);
    try {
      await onSubmit(value);
    } catch (caught: unknown) {
      setError(caught);
      // Only on failure: on success the parent closes the form.
      submittingRef.current = false;
      setSubmitting(false);
    }
  }

  const helpId = `${id}-email-help`;
  const errorId = `${id}-email-error`;

  return (
    <section aria-labelledby={`${id}-title`} className="mb-4">
      <h2 id={`${id}-title`} ref={headingRef} tabIndex={-1}>
        {t('teamManagers.form.title')}
      </h2>
      {/* The message receives the focus after a failed save; -1 keeps it out of the Tab order. */}
      <div ref={errorRef} tabIndex={-1}>
        {error !== null ? <ManagerErrorAlert error={error} /> : null}
      </div>
      <Form noValidate onSubmit={(event) => void handleSubmit(event)}>
        <Form.Group className="mb-3" controlId={`${id}-email`}>
          <Form.Label>{t('teamManagers.form.email')}</Form.Label>
          <Form.Control
            ref={inputRef}
            type="email"
            size="lg"
            autoComplete="off"
            inputMode="email"
            spellCheck={false}
            value={email}
            onChange={(event) => {
              setEmail(event.target.value);
              setProblem(null);
            }}
            isInvalid={problem !== null}
            aria-invalid={problem !== null}
            aria-describedby={problem === null ? helpId : `${errorId} ${helpId}`}
          />
          <Form.Control.Feedback type="invalid" id={errorId}>
            {problem === null
              ? null
              : t(problem === 'required' ? 'teamManagers.form.required' : 'teamManagers.form.invalid')}
          </Form.Control.Feedback>
          <Form.Text id={helpId}>{t('teamManagers.form.help')}</Form.Text>
        </Form.Group>
        <div className="action-group">
          <ActionButton type="submit" variant="primary" icon="check" disabled={submitting}>
            {submitting ? t('teamManagers.form.submitting') : t('teamManagers.form.submit')}
          </ActionButton>
          <ActionButton icon="close" type="button" onClick={onCancel} disabled={submitting}>
            {t('teamManagers.form.cancel')}
          </ActionButton>
        </div>
      </Form>
    </section>
  );
}
