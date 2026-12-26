import { useEffect, useId, useRef, useState } from 'react';
import type { SubmitEvent } from 'react';
import Form from 'react-bootstrap/Form';

import { useTranslation } from '../../i18n/use-translation';
import { ActionButton } from '../../ui/ActionButton';
import { ErrorAlert } from '../../ui/ErrorAlert';
import {
  ACCOUNT_LIMITS,
  type AccountField,
  type AccountFormProblems,
  type AccountFormValues,
  accountProblemsOf,
  accountProblemText,
  checkAccountForm,
  EMPTY_ACCOUNT_FORM,
  firstAccountProblemField,
} from '../account-form';

export interface CreateAccountFormProps {
  /**
   * Sends the checked values. A rejection is shown: rules the API reports on a field next to it,
   * anything else (for example `USER_EMAIL_TAKEN`) above the form.
   */
  onSubmit: (values: AccountFormValues) => Promise<void>;
  onCancel: () => void;
}

const NO_PROBLEMS: AccountFormProblems = {};

/**
 * Form to create an account: the email (required) and a display name (optional). The account gets no
 * password here; it sets one with the invitation link shown after the creation. Its heading receives
 * the focus when it opens; a problem focuses its field, any other rejection focuses the message above
 * the form, which keeps the values so they can be fixed. A second fast click does not send twice.
 */
export function CreateAccountForm({ onSubmit, onCancel }: CreateAccountFormProps) {
  const { t } = useTranslation();
  const [values, setValues] = useState(EMPTY_ACCOUNT_FORM);
  const [problems, setProblems] = useState(NO_PROBLEMS);
  const [error, setError] = useState<unknown>(null);
  const [submitting, setSubmitting] = useState(false);
  // State updates only show on the next render; the ref stops a second fast click at once.
  const submittingRef = useRef(false);

  const id = useId();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const errorRef = useRef<HTMLDivElement>(null);
  const emailRef = useRef<HTMLInputElement>(null);
  const displayNameRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    headingRef.current?.focus();
  }, []);

  useEffect(() => {
    if (error !== null) {
      errorRef.current?.focus();
    }
  }, [error]);

  function focusField(field: AccountField) {
    (field === 'email' ? emailRef : displayNameRef).current?.focus();
  }

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submittingRef.current) {
      return;
    }
    const checked = checkAccountForm(values);
    setProblems(checked);
    const first = firstAccountProblemField(checked);
    if (first !== undefined) {
      focusField(first);
      return;
    }
    setError(null);
    submittingRef.current = true;
    setSubmitting(true);
    try {
      await onSubmit(values);
    } catch (caught: unknown) {
      const reported = accountProblemsOf(caught);
      const field = reported === undefined ? undefined : firstAccountProblemField(reported);
      if (reported === undefined || field === undefined) {
        setError(caught);
      } else {
        setProblems(reported);
        focusField(field);
      }
      // Only on failure: on success the parent closes the form.
      submittingRef.current = false;
      setSubmitting(false);
    }
  }

  function update(field: AccountField, value: string) {
    setValues((current) => ({ ...current, [field]: value }));
    setProblems((current) => ({ ...current, [field]: undefined }));
  }

  function fieldA11y(field: AccountField) {
    const helpId = `${id}-${field}-help`;
    const errorId = `${id}-${field}-error`;
    const text = accountProblemText(field, problems, t);
    const invalid = text !== undefined;
    return { text, invalid, describedBy: invalid ? `${errorId} ${helpId}` : helpId, helpId, errorId };
  }

  const email = fieldA11y('email');
  const displayName = fieldA11y('displayName');

  return (
    <section aria-labelledby={`${id}-title`} className="mb-4">
      <h2 id={`${id}-title`} ref={headingRef} tabIndex={-1}>
        {t('accounts.create.title')}
      </h2>
      {/* The message receives the focus after a failed save; -1 keeps it out of the Tab order. */}
      <div ref={errorRef} tabIndex={-1}>
        {error !== null ? <ErrorAlert error={error} /> : null}
      </div>
      <Form noValidate onSubmit={(event) => void handleSubmit(event)}>
        <Form.Group className="mb-3" controlId={`${id}-email`}>
          <Form.Label>{t('accounts.create.email')}</Form.Label>
          <Form.Control
            ref={emailRef}
            name="email"
            type="email"
            size="lg"
            autoComplete="off"
            inputMode="email"
            autoCapitalize="none"
            spellCheck={false}
            value={values.email}
            onChange={(event) => {
              update('email', event.target.value);
            }}
            isInvalid={email.invalid}
            aria-invalid={email.invalid}
            aria-describedby={email.describedBy}
          />
          <Form.Control.Feedback type="invalid" id={email.errorId}>
            {email.text}
          </Form.Control.Feedback>
          <Form.Text id={email.helpId}>{t('accounts.create.emailHelp')}</Form.Text>
        </Form.Group>
        <Form.Group className="mb-3" controlId={`${id}-displayName`}>
          <Form.Label>{t('accounts.create.displayName')}</Form.Label>
          <Form.Control
            ref={displayNameRef}
            name="displayName"
            size="lg"
            autoComplete="off"
            value={values.displayName}
            onChange={(event) => {
              update('displayName', event.target.value);
            }}
            isInvalid={displayName.invalid}
            aria-invalid={displayName.invalid}
            aria-describedby={displayName.describedBy}
          />
          <Form.Control.Feedback type="invalid" id={displayName.errorId}>
            {displayName.text}
          </Form.Control.Feedback>
          <Form.Text id={displayName.helpId}>
            {t('accounts.create.displayNameHelp', { max: ACCOUNT_LIMITS.displayNameMaxLength })}
          </Form.Text>
        </Form.Group>
        {/* One per row, so the main action is full width on a phone. */}
        <div className="action-stack">
          <ActionButton type="submit" variant="primary" icon="check" disabled={submitting}>
            {submitting ? t('accounts.create.submitting') : t('accounts.create.submit')}
          </ActionButton>
          <ActionButton icon="close" type="button" onClick={onCancel} disabled={submitting}>
            {t('accounts.create.cancel')}
          </ActionButton>
        </div>
      </Form>
    </section>
  );
}
