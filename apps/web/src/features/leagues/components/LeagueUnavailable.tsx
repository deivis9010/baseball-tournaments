import Button from 'react-bootstrap/Button';
import Container from 'react-bootstrap/Container';
import { Link } from 'react-router';

import { ApiError } from '../../../core/http/api-error';
import { useTranslation } from '../../../core/i18n/use-translation';
import { useDocumentTitle } from '../../../core/routing/use-document-title';
import { ErrorAlert } from '../../../core/ui/ErrorAlert';
import { LEAGUE_PICKER_PATH } from '../league-paths';

export interface LeagueUnavailableProps {
  /** Why the league could not be opened; only its translated code is shown. */
  error: unknown;
  onRetry: () => void;
}

/** A client error (4xx: no access, no such league, malformed id) does not change by asking again. */
function canRetry(error: unknown): boolean {
  return !(error instanceof ApiError && error.status >= 400 && error.status < 500);
}

/**
 * The league in the address could not be opened: says so with the API's error (403, 404...), offers
 * the way back to the picker and, for errors that may pass (network, server), a retry.
 */
export function LeagueUnavailable({ error, onRetry }: LeagueUnavailableProps) {
  const { t } = useTranslation();
  useDocumentTitle(t('leagues.unavailable.title'), t('app.name'));

  return (
    <Container>
      <h1>{t('leagues.unavailable.title')}</h1>
      <ErrorAlert error={error} />
      <div className="d-flex flex-column flex-sm-row gap-2">
        {canRetry(error) ? (
          <Button size="lg" onClick={onRetry}>
            {t('leagues.picker.retry')}
          </Button>
        ) : null}
        <Link to={LEAGUE_PICKER_PATH} className="btn btn-outline-primary btn-lg">
          {t('leagues.unavailable.back')}
        </Link>
      </div>
    </Container>
  );
}
