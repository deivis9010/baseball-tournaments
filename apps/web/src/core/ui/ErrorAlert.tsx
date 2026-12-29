import type { ReactNode } from 'react';
import Alert from 'react-bootstrap/Alert';

import { ApiError } from '../http/api-error';
import { useTranslation } from '../i18n/use-translation';
import { useTranslateError } from './use-translate-error';

export interface ErrorAlertProps {
  /** Any thrown value. Only its translated code is shown, never its message or details. */
  error: unknown;
  className?: string;
  /** Extra content under the text, for example a link that helps to fix the error. */
  children?: ReactNode;
}

/**
 * Shows an error as translated plain text, with the request id as a support reference when known.
 * Domain codes get their text from the app's `ErrorTextProvider`.
 */
export function ErrorAlert({ error, className, children }: ErrorAlertProps) {
  const { t } = useTranslation();
  const translateError = useTranslateError();
  const requestId = error instanceof ApiError ? error.requestId : undefined;

  return (
    <Alert variant="danger" role="alert" className={className}>
      <p className="mb-0">{translateError(error)}</p>
      {children}
      {requestId ? <p className="mb-0 mt-2 small">{t('errors.reference', { id: requestId })}</p> : null}
    </Alert>
  );
}
