import './auth-page.css';

import { useEffect, useId, useRef, useState } from 'react';
import type { SubmitEvent } from 'react';
import Container from 'react-bootstrap/Container';
import Form from 'react-bootstrap/Form';
import { Navigate, useSearchParams } from 'react-router';

import type { TranslationKey } from '../../i18n/types';
import { useTranslation } from '../../i18n/use-translation';
import { useDocumentTitle } from '../../routing/use-document-title';
import { SIGN_IN_PARAMS } from '../../session/RequireSession';
import { safeRedirectPath } from '../../session/safe-redirect';
import { useSession } from '../../session/use-session';
import { ErrorAlert } from '../../ui/ErrorAlert';
import { Notice } from '../../ui/Notice';
import { LoadingStatus } from '../../ui/LoadingStatus';
import { useTranslateError } from '../../ui/use-translate-error';
import { ActionButton } from '../../ui/ActionButton';

export interface SignInPageProps {
  /** Translation key of the app name, used in the tab title. */
  appNameKey: TranslationKey;
  /** Where to go after signing in when `next` is missing or not a safe internal path. */
  defaultRedirect: string;
}

interface FieldErrors {
  readonly email: boolean;
  readonly password: boolean;
}

const NO_FIELD_ERRORS: FieldErrors = { email: false, password: false };

/**
 * Sign in with email and password. Once signed in (also when the session already existed) it goes to
 * the safe `next` path. Empty fields are reported next to each field; an API error is shown above
 * the form and receives the focus, so a screen reader user hears it right after submitting.
 */
export function SignInPage({ appNameKey, defaultRedirect }: SignInPageProps) {
  const { t } = useTranslation();
  const translateError = useTranslateError();
  const { state, signIn } = useSession();
  const [searchParams] = useSearchParams();
  useDocumentTitle(t('auth.signIn.title'), t(appNameKey));

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>(NO_FIELD_ERRORS);
  const [error, setError] = useState<unknown>(null);
  const [submitting, setSubmitting] = useState(false);

  const emailId = useId();
  const passwordId = useId();
  const noticeId = useId();
  const emailErrorId = `${emailId}-error`;
  const passwordErrorId = `${passwordId}-error`;
  const errorRef = useRef<HTMLDivElement>(null);
  const emailRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (error !== null) {
      errorRef.current?.focus();
    }
  }, [error]);

  const expired = searchParams.get(SIGN_IN_PARAMS.EXPIRED) === '1';
  const passwordReset = searchParams.get(SIGN_IN_PARAMS.PASSWORD_RESET) === '1';
  // A sign out the API did not confirm: the user is signed out here, and is told so.
  const signOutError = state.status === 'anonymous' ? state.signOutError : undefined;
  const notice = expired
    ? t('auth.signIn.expired')
    : passwordReset
      ? t('auth.signIn.passwordReset')
      : signOutError
        ? translateError(signOutError)
        : undefined;
  const showNotice = notice !== undefined && state.status !== 'unknown';
  // A notice shown with the form describes the heading, which gets the focus after the redirect
  // (FocusOnNavigate), so screen readers announce why the user is here, once. A notice that appears
  // after the form was already shown without one (an unconfirmed logout is known up to
  // `LOGOUT_TIMEOUT_MS` after arriving) gets no focus: it goes into a live region instead, never both.
  const [formShownWithoutNotice, setFormShownWithoutNotice] = useState(false);
  if (!formShownWithoutNotice && state.status !== 'unknown' && state.status !== 'authenticated' && !showNotice) {
    // Derived from what was already rendered: React re-renders at once, before the browser paints.
    setFormShownWithoutNotice(true);
  }
  const noticeOnLoad = showNotice && !formShownWithoutNotice;
  const noticeLater = showNotice && formShownWithoutNotice;

  if (state.status === 'authenticated') {
    return <Navigate to={safeRedirectPath(searchParams.get(SIGN_IN_PARAMS.NEXT), defaultRedirect)} replace />;
  }

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) {
      return;
    }
    const trimmedEmail = email.trim();
    const errors: FieldErrors = { email: trimmedEmail === '', password: password === '' };
    setFieldErrors(errors);
    if (errors.email || errors.password) {
      (errors.email ? emailRef : passwordRef).current?.focus();
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      await signIn({ email: trimmedEmail, password });
    } catch (caught: unknown) {
      setError(caught);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Container className="auth-page">
      <h1 aria-describedby={noticeOnLoad ? noticeId : undefined}>{t('auth.signIn.title')}</h1>
      {state.status === 'unknown' ? (
        <LoadingStatus label={t('session.loading')} />
      ) : (
        <>
          {noticeOnLoad ? (
            <Notice id={noticeId} variant={passwordReset && !expired ? 'success' : 'warning'}>
              {notice}
            </Notice>
          ) : null}
          {/* Always present, so a notice that appears in it later is announced as a change. */}
          <div role="status">
            {noticeLater ? (
              <Notice id={noticeId} variant={passwordReset && !expired ? 'success' : 'warning'}>
                {notice}
              </Notice>
            ) : null}
          </div>
          {/* The summary receives the focus after a failed sign in; -1 keeps it out of the Tab order. */}
          <div ref={errorRef} tabIndex={-1} className="auth-page-error">
            {error !== null ? <ErrorAlert error={error} /> : null}
          </div>
          <Form noValidate onSubmit={(event) => void handleSubmit(event)}>
            <Form.Group className="mb-3" controlId={emailId}>
              <Form.Label>{t('auth.signIn.email')}</Form.Label>
              <Form.Control
                ref={emailRef}
                type="email"
                name="email"
                size="lg"
                autoComplete="username"
                inputMode="email"
                value={email}
                onChange={(event) => {
                  setEmail(event.target.value);
                }}
                isInvalid={fieldErrors.email}
                aria-invalid={fieldErrors.email}
                aria-describedby={fieldErrors.email ? emailErrorId : undefined}
              />
              <Form.Control.Feedback type="invalid" id={emailErrorId}>
                {t('auth.signIn.emailRequired')}
              </Form.Control.Feedback>
            </Form.Group>
            <Form.Group className="mb-3" controlId={passwordId}>
              <Form.Label>{t('auth.signIn.password')}</Form.Label>
              <Form.Control
                ref={passwordRef}
                type="password"
                name="password"
                size="lg"
                autoComplete="current-password"
                value={password}
                onChange={(event) => {
                  setPassword(event.target.value);
                }}
                isInvalid={fieldErrors.password}
                aria-invalid={fieldErrors.password}
                aria-describedby={fieldErrors.password ? passwordErrorId : undefined}
              />
              <Form.Control.Feedback type="invalid" id={passwordErrorId}>
                {t('auth.signIn.passwordRequired')}
              </Form.Control.Feedback>
            </Form.Group>
            <ActionButton type="submit" variant="primary" icon="login" className="w-100" disabled={submitting}>
              {submitting ? t('auth.signIn.submitting') : t('auth.signIn.submit')}
            </ActionButton>
          </Form>
        </>
      )}
    </Container>
  );
}
