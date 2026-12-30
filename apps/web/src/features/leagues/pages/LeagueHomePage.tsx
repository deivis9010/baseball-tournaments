import '../league-home.css';

import Container from 'react-bootstrap/Container';
import { Link } from 'react-router';

import type { ActionIconName } from '../../../core/ui/ActionIcon';
import { ActionIcon } from '../../../core/ui/ActionIcon';
import { useTranslation } from '../../../core/i18n/use-translation';
import { useDocumentTitle } from '../../../core/routing/use-document-title';
import { LeagueRolesCard } from '../../league-roles/components/LeagueRolesCard';
import { MyGamesCard } from '../../my-games/components/MyGamesCard';
import { MyTeamsCard } from '../components/MyTeamsCard';
import { useLeague } from '../league-context';
import { LEAGUE_SECTION_LABEL_KEYS, LEAGUE_SECTIONS, type LeagueSection, leaguePath } from '../league-paths';

/** The icon of each section: the same icon wherever the section appears. */
const SECTION_ICONS: Readonly<Record<LeagueSection, ActionIconName>> = {
  categories: 'categories',
  seasons: 'seasons',
  tournaments: 'tournaments',
  venues: 'venues',
  umpires: 'umpires',
  teams: 'teams',
  players: 'players',
};

/**
 * Home of a league: its name, "my games" for a scorer, "my team" for a manager, the roles of the league for a super admin, and a
 * card for each of its sections.
 */
export function LeagueHomePage() {
  const { t } = useTranslation();
  const league = useLeague();
  const name = league.name ?? t('leagues.home.fallbackName');
  useDocumentTitle(name, t('app.name'));

  return (
    <Container>
      <h1 className="text-break">{name}</h1>
      <p>{t('leagues.home.description')}</p>
      <MyGamesCard />
      <MyTeamsCard />
      <LeagueRolesCard />
      <nav aria-label={t('leagues.home.sections')}>
        <ul className="league-sections">
          {LEAGUE_SECTIONS.map((section) => (
            <li key={section}>
              <Link to={leaguePath(league.id, section)} className="league-section">
                <span className="league-section-icon">
                  <ActionIcon name={SECTION_ICONS[section]} />
                </span>
                <span className="league-section-name">{t(LEAGUE_SECTION_LABEL_KEYS[section])}</span>
                <ActionIcon name="next" />
              </Link>
            </li>
          ))}
        </ul>
      </nav>
    </Container>
  );
}
