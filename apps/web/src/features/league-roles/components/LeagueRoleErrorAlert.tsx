import { ERROR_CODES } from '@baseball-tournaments/contracts/core';
import Alert from 'react-bootstrap/Alert';

import { ApiError } from '../../../core/http/api-error';
import { isValidationErrorDetails } from '../../../core/http/is-validation-error-details';
import type { TranslationKey } from '../../../core/i18n/types';
import { useTranslation } from '../../../core/i18n/use-translation';
import { ErrorAlert } from '../../../core/ui/ErrorAlert';

/** Field and constraint the API reports for a role it does not know (`ORGANIZATION_ROLE_CONSTRAINT`). */
const ROLE_FIELD = 'role';
const ROLE_CONSTRAINT = 'isOrganizationRole';

/**
 * Codes whose generic text would mislead on this screen ("the user may have been deleted", "before
 * creating a link"): they get a text about league roles. Any other code keeps the shared text.
 */
const ROLE_ERROR_TEXTS: Readonly<Record<string, TranslationKey>> = {
  [ERROR_CODES.MEMBERSHIP_EXISTS]: 'leagueRoles.errors.MEMBERSHIP_EXISTS',
  [ERROR_CODES.USER_NOT_FOUND]: 'leagueRoles.errors.USER_NOT_FOUND',
  [ERROR_CODES.USER_INACTIVE]: 'leagueRoles.errors.USER_INACTIVE',
};

/** True for a `400 VALIDATION_FAILED` that names the role as not registered by the app. */
function isRoleRejected(error: ApiError): boolean {
  return (
    error.code === ERROR_CODES.VALIDATION_FAILED &&
    isValidationErrorDetails(error.details) &&
    error.details.fields.some(({ field, constraints }) => field === ROLE_FIELD && constraints.includes(ROLE_CONSTRAINT))
  );
}

/** True when the rejection says the chosen account is gone or deactivated: the search list was stale. */
export function isStaleAccountError(error: unknown): boolean {
  return (
    error instanceof ApiError && (error.code === ERROR_CODES.USER_NOT_FOUND || error.code === ERROR_CODES.USER_INACTIVE)
  );
}

/** The text of a rejection of the assignment, or `undefined` for the shared text of `ErrorAlert`. */
export function roleErrorText(error: unknown): TranslationKey | undefined {
  if (!(error instanceof ApiError)) {
    return undefined;
  }
  return isRoleRejected(error) ? 'leagueRoles.form.constraints.isOrganizationRole' : ROLE_ERROR_TEXTS[error.code];
}

export interface LeagueRoleErrorAlertProps {
  error: unknown;
}

/** `ErrorAlert` with the league role texts above; the same look and the request id as a support reference. */
export function LeagueRoleErrorAlert({ error }: LeagueRoleErrorAlertProps) {
  const { t } = useTranslation();
  const key = roleErrorText(error);
  if (!(error instanceof ApiError) || key === undefined) {
    return <ErrorAlert error={error} />;
  }
  return (
    <Alert variant="danger" role="alert">
      <p className="mb-0">{t(key)}</p>
      {error.requestId ? <p className="mb-0 mt-2 small">{t('errors.reference', { id: error.requestId })}</p> : null}
    </Alert>
  );
}
