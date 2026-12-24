import Alert from 'react-bootstrap/Alert';

import { ApiError } from '../../../core/http/api-error';
import type { TranslationKey } from '../../../core/i18n/types';
import { useTranslation } from '../../../core/i18n/use-translation';
import { ErrorAlert } from '../../../core/ui/ErrorAlert';

/**
 * Codes whose generic text would mislead on this screen ("the user may have been deleted", "register
 * it"): they get a text about managers. Any other code keeps the shared text of `ErrorAlert`.
 */
const MANAGER_ERROR_TEXTS: Readonly<Record<string, TranslationKey>> = {
  USER_NOT_FOUND: 'teamManagers.errors.USER_NOT_FOUND',
  MEMBERSHIP_EXISTS: 'teamManagers.errors.MEMBERSHIP_EXISTS',
  TEAM_INACTIVE: 'teamManagers.errors.TEAM_INACTIVE',
};

export interface ManagerErrorAlertProps {
  error: unknown;
  className?: string;
}

/** `ErrorAlert` with the manager texts above; the same look and the request id as a support reference. */
export function ManagerErrorAlert({ error, className }: ManagerErrorAlertProps) {
  const { t } = useTranslation();
  const key = error instanceof ApiError ? MANAGER_ERROR_TEXTS[error.code] : undefined;
  if (!(error instanceof ApiError) || key === undefined) {
    return <ErrorAlert error={error} className={className} />;
  }
  return (
    <Alert variant="danger" role="alert" className={className}>
      <p className="mb-0">{t(key)}</p>
      {error.requestId ? <p className="mb-0 mt-2 small">{t('errors.reference', { id: error.requestId })}</p> : null}
    </Alert>
  );
}
