import './auth-page.css';

import { useEffect, useId, useRef, useState } from 'react';
import type { SubmitEvent } from 'react';
import Container from 'react-bootstrap/Container';
import Form from 'react-bootstrap/Form';
import { useNavigate } from 'react-router';

import type { TranslationKey } from '../../i18n/types';
import { useTranslation } from '../../i18n/use-translation';
import { useDocumentTitle } from '../../routing/use-document-title';
import { useSession } from '../../session/use-session';
import { Notice } from '../../ui/Notice';
import { ErrorAlert } from '../../ui/ErrorAlert';
import { PASSWORD_CHANGED_STATE } from '../navigation-state';
import { NewPasswordFields } from '../NewPasswordFields';
import { ActionButton, ActionLink } from '../../ui/ActionButton';
import {
  checkConfirmation,
  checkNewPassword,
  type ConfirmationProblem,
  confirmationProblemText,
  newPasswordConstraintOf,
  type NewPasswordProblem,
  newPasswordProblemText,
} from '../password-form';

export interface ChangePasswordPageProps {
  /** Translation key of the app name, used in the tab title. */
  appNameKey: TranslationKey;
  /** Where to go after the change ("my account"), which then says the password was changed. */
  donePath: string;
}

interface FieldProblems {
  readonly currentPassword: boolean;
  readonly newPassword?: NewPasswordProblem;
  readonly confirmation?: ConfirmationProblem;
}

const NO_PROBLEMS: FieldProblems = { currentPassword: false };

/**
 * Changes the password of the signed-in account. It is also where an account with
 * `mustChangePassword` is sent: then it says so, offers no way back and keeps a sign out button (which
 * always ends the session on this device). The length policy and the confirmation are checked before
 * sending; a rule the API reports on the new password is shown next to it; any other API error (for
 * example `CURRENT_PASSWORD_INCORRECT`) is shown above the form and receives the focus.
 *
 * On success the session controller keeps the session with the new token and loads the account again,
 * so `mustChangePassword` is cleared, and the page goes to `donePath`.
 */
export function ChangePasswordPage({ appNameKey, donePath }: ChangePasswordPageProps) {
  const { t } = useTranslation();
  const { state, signOut, changePassword } = useSession();
  const navigate = useNavigate();
  useDocumentTitle(t('auth.changePassword.title'), t(appNameKey));

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [problems, setProblems] = useState<FieldProblems>(NO_PROBLEMS);
  const [error, setError] = useState<unknown>(null);
  const [submitting, setSubmitting] = useState(false);

  const currentId = useId();
  const noticeId = useId();
  const currentErrorId = `${currentId}-error`;
  const errorRef = useRef<HTMLDivElement>(null);
  const currentRef = useRef<HTMLInputElement>(null);
  const newPasswordRef = useRef<HTMLInputElement>(null);
  const confirmationRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (error !== null) {
      errorRef.current?.focus();
    }
  }, [error]);

  const forced = state.status === 'authenticated' && state.me.mustChangePassword;

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) {
      return;
    }
    const checked: FieldProblems = {
      currentPassword: currentPassword === '',
      newPassword: checkNewPassword(newPassword),
      confirmation: checkConfirmation(newPassword, confirmation),
    };
    setProblems(checked);
    if (checked.currentPassword) {
      currentRef.current?.focus();
      return;
    }
    if (checked.newPassword !== undefined) {
      newPasswordRef.current?.focus();
      return;
    }
    if (checked.confirmation !== undefined) {
      confirmationRef.current?.focus();
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      await changePassword({ currentPassword, newPassword });
      void navigate(donePath, { state: PASSWORD_CHANGED_STATE });
    } catch (caught: unknown) {
      const constraint = newPasswordConstraintOf(caught);
      if (constraint === undefined) {
        setError(caught);
      } else {
        setProblems({ currentPassword: false, newPassword: constraint });
        newPasswordRef.current?.focus();
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Container className="auth-page">
      <h1 aria-describedby={forced ? noticeId : undefined}>{t('auth.changePassword.title')}</h1>
      {forced ? (
        <Notice id={noticeId} variant="warning">
          {t('auth.changePassword.required')}
        </Notice>
      ) : null}
      {/* The summary receives the focus after a failed change; -1 keeps it out of the Tab order. */}
      <div ref={errorRef} tabIndex={-1} className="auth-page-error">
        {error !== null ? <ErrorAlert error={error} /> : null}
      </div>
      <Form noValidate onSubmit={(event) => void handleSubmit(event)}>
        <Form.Group className="mb-3" controlId={currentId}>
          <Form.Label>{t('auth.changePassword.currentPassword')}</Form.Label>
          <Form.Control
            ref={currentRef}
            type="password"
            name="currentPassword"
            size="lg"
            autoComplete="current-password"
            value={currentPassword}
            onChange={(event) => {
              setCurrentPassword(event.target.value);
            }}
            isInvalid={problems.currentPassword}
            aria-invalid={problems.currentPassword}
            aria-describedby={problems.currentPassword ? currentErrorId : undefined}
          />
          <Form.Control.Feedback type="invalid" id={currentErrorId}>
            {t('auth.changePassword.currentRequired')}
          </Form.Control.Feedback>
        </Form.Group>
        <NewPasswordFields
          newPassword={newPassword}
          confirmation={confirmation}
          onNewPasswordChange={setNewPassword}
          onConfirmationChange={setConfirmation}
          newPasswordError={
            problems.newPassword === undefined ? undefined : newPasswordProblemText(problems.newPassword, t)
          }
          confirmationError={
            problems.confirmation === undefined ? undefined : confirmationProblemText(problems.confirmation, t)
          }
          newPasswordRef={newPasswordRef}
          confirmationRef={confirmationRef}
        />
        <ActionButton type="submit" variant="primary" icon="key" className="w-100" disabled={submitting}>
          {submitting ? t('auth.changePassword.submitting') : t('auth.changePassword.submit')}
        </ActionButton>
      </Form>
      <div className="action-stack mt-3">
        {forced ? (
          <ActionButton icon="logout" onClick={() => void signOut()}>
            {t('session.signOut')}
          </ActionButton>
        ) : (
          <ActionLink to={donePath} icon="close">
            {t('auth.changePassword.cancel')}
          </ActionLink>
        )}
      </div>
    </Container>
  );
}
