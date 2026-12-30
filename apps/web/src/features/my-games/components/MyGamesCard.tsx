import { Link } from 'react-router';

import { useTranslation } from '../../../core/i18n/use-translation';
import { ActionIcon } from '../../../core/ui/ActionIcon';
import { useLeague } from '../../leagues/league-context';
import { myGamesPath } from '../my-games-paths';
import { useIsLeagueScorer } from '../use-is-league-scorer';

/**
 * A link to "my games" on the league home, as a full-width card of at least 44 px, the same shape as the
 * roles card. Only an account with the scorer role in the league sees it; it asks the API nothing (the
 * page loads the games). The route and the API check the role again.
 */
export function MyGamesCard() {
  const { t } = useTranslation();
  const league = useLeague();
  const isScorer = useIsLeagueScorer();

  if (!isScorer) {
    return null;
  }

  return (
    <div className="list-group mb-4">
      <Link
        to={myGamesPath(league.id)}
        className="list-group-item list-group-item-action d-flex align-items-center justify-content-between gap-2 px-3 py-3"
      >
        <span className="text-break">
          <span className="d-block fw-semibold">{t('myGames.card.title')}</span>{' '}
          <span className="d-block small text-body-secondary">{t('myGames.card.description')}</span>
        </span>
        <ActionIcon name="next" />
      </Link>
    </div>
  );
}
