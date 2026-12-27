import { Link } from 'react-router';

import { isSuperAdmin } from '../../../app/access';
import { useTranslation } from '../../../core/i18n/use-translation';
import { useSession } from '../../../core/session/use-session';
import { ActionIcon } from '../../../core/ui/ActionIcon';
import { useLeague } from '../../leagues/league-context';
import { leagueRolesPath } from '../league-roles-paths';

/**
 * A link to the roles of the league on its home, as a full-width card of at least 44 px. Only a super
 * admin sees it (the list carries the emails of the accounts); the route and the API check it again.
 */
export function LeagueRolesCard() {
  const { t } = useTranslation();
  const { state } = useSession();
  const league = useLeague();

  if (state.status !== 'authenticated' || !isSuperAdmin(state.me)) {
    return null;
  }

  return (
    <div className="list-group mb-4">
      <Link
        to={leagueRolesPath(league.id)}
        className="list-group-item list-group-item-action d-flex align-items-center justify-content-between gap-2 px-3 py-3"
      >
        <span className="text-break">
          <span className="d-block fw-semibold">{t('leagueRoles.card.title')}</span>{' '}
          <span className="d-block small text-body-secondary">{t('leagueRoles.card.description')}</span>
        </span>
        <ActionIcon name="next" />
      </Link>
    </div>
  );
}
