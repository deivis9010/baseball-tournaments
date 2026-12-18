import './auth-page.css';

import { useEffect, useId, useRef, useState } from 'react';
import type { SubmitEvent } from 'react';
import Container from 'react-bootstrap/Container';
import Form from 'react-bootstrap/Form';
import { useLocation, useNavigate } from 'react-router';

import { ApiError } from '../../http/api-error';
import { WEB_ERROR_CODES } from '../../http/error-codes';
import type { TranslationKey } from '../../i18n/types';
import { useTranslation } from '../../i18n/use-translation';
import { useDocumentTitle } from '../../routing/use-document-title';
import { SIGN_IN_PARAMS } from '../../session/RequireSession';
import { useSession } from '../../session/use-session';
import { Notice } from '../../ui/Notice';
import { ErrorAlert } from '../../ui/ErrorAlert';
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

/** Name of the fragment parameter that carries the setup link token: `#token=<token>`. */
export const RESET_TOKEN_PARAM = 'token';

/** Reads the setup link token from a location hash (`#token=...`), or `null` when there is none. */
export function readResetToken(hash: string): string | null {
  const token = new URLSearchParams(hash.startsWith('#') ? hash.slice(1) : hash).get(RESET_TOKEN_PARAM);
  return token === null || token === '' ? null : token;
}

export interface ResetPasswordPageProps {
  /** Translation key of the app name, used in the tab title. */
  appNameKey: TranslationKey;
  /** Path of the sign in page, where the user goes after setting the password. */
  signInPath: string;
}

interface FieldProblems {
  readonly newPassword?: NewPasswordProblem;
  readonly confirmation?: ConfirmationProblem;
}

/**
 * Sets a password with a one-use setup link (`/reset-password#token=...`), invitation or recovery.
 *
 * The token travels in the URL fragment, which the browser never sends to a server. On load the page
 * keeps it in component memory only and removes the fragment from the address at once (before any
 * request), so it does not stay in the address bar, the history entry or a later `Referer`. It is
 * never logged or stored. Any token failure is one answer from the API (`PASSWORD_SETUP_TOKEN_INVALID`,
 * OWASP A07): the page says the link is not valid and offers no form, since the link is spent.
 *
 * On success the session controller ends any session of this tab (the API revoked every session of
 * that account, and the tab might show another account), then the page goes to sign in with a notice.
 */
export function ResetPasswordPage({ appNameKey, signInPath }: ResetPasswordPageProps) {
  const { t } = useTranslation();
  const { resetPassword } = useSession();
  const location = useLocation();
  const navigate = useNavigate();
  useDocumentTitle(t('auth.resetPassword.title'), t(appNameKey));

  // Read once, from the address the page was opened with: a pure read, so StrictMode's double call
  // gives the same value. The effect below then removes it from the address.
  const [token] = useState(() => readResetToken(location.hash));
  const [newPassword, setNewPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [problems, setProblems] = useState<FieldProblems>({});
  const [error, setError] = useState<unknown>(null);
  const [linkInvalid, setLinkInvalid] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const noticeId = useId();
  const errorRef = useRef<HTMLDivElement>(null);
  const newPasswordRef = useRef<HTMLInputElement>(null);
  const confirmationRef = useRef<HTMLInputElement>(null);

  const { hash, pathname, search } = location;
  useEffect(() => {
    if (hash === '') {
      return;
    }
    // First the real address bar, synchronously (keeping the router's history state)...
    window.history.replaceState(window.history.state, '', `${pathname}${search}`);
    // ...then the router's own location, so `useLocation` no longer carries the token either.
    void navigate({ pathname, search }, { replace: true });
  }, [hash, pathname, search, navigate]);

  useEffect(() => {
    if (error !== null) {
      errorRef.current?.focus();
    }
  }, [error]);

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting || token === null) {
      return;
    }
    const checked: FieldProblems = {
      newPassword: checkNewPassword(newPassword),
      confirmation: checkConfirmation(newPassword, confirmation),
    };
    setProblems(checked);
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
      await resetPassword({ token, newPassword });
      const params = new URLSearchParams({ [SIGN_IN_PARAMS.PASSWORD_RESET]: '1' });
      void navigate(`${signInPath}?${params.toString()}`, { replace: true });
    } catch (caught: unknown) {
      const constraint = newPasswordConstraintOf(caught);
      if (constraint !== undefined) {
        setProblems({ newPassword: constraint });
        newPasswordRef.current?.focus();
      } else if (caught instanceof ApiError && caught.code === WEB_ERROR_CODES.PASSWORD_SETUP_TOKEN_INVALID) {
        setLinkInvalid(true);
        setError(caught);
      } else {
        setError(caught);
      }
    } finally {
      setSubmitting(false);
    }
  }

  const showForm = token !== null && !linkInvalid;

  return (
    <Container className="auth-page">
      <h1 aria-describedby={token === null ? noticeId : undefined}>{t('auth.resetPassword.title')}</h1>
      {/* The summary receives the focus after a failed request; -1 keeps it out of the Tab order. */}
      <div ref={errorRef} tabIndex={-1} className="auth-page-error">
        {error !== null ? <ErrorAlert error={error} /> : null}
      </div>
      {token === null ? (
        <Notice id={noticeId} variant="warning">
          {t('auth.resetPassword.missingToken')}
        </Notice>
      ) : null}
      {showForm ? (
        <>
          <p>{t('auth.resetPassword.intro')}</p>
          <Form noValidate onSubmit={(event) => void handleSubmit(event)}>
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
            <ActionButton type="submit" variant="primary" icon="check" className="w-100" disabled={submitting}>
              {submitting ? t('auth.resetPassword.submitting') : t('auth.resetPassword.submit')}
            </ActionButton>
          </Form>
        </>
      ) : (
        <ActionLink to={signInPath} icon="login" variant="primary">
          {t('auth.resetPassword.goToSignIn')}
        </ActionLink>
      )}
    </Container>
  );
}
