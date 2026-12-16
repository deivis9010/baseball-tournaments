import Container from 'react-bootstrap/Container';
import { Link } from 'react-router';

import { useTranslation } from '../../../core/i18n/use-translation';
import { useDocumentTitle } from '../../../core/routing/use-document-title';
import { useLeague } from '../league-context';
import { LEAGUE_SECTION_LABEL_KEYS, type LeagueSection, leaguePath } from '../league-paths';

export interface LeagueSectionPageProps {
  section: LeagueSection;
}

/**
 * Placeholder of a league section whose screens do not exist yet: its name, a "coming soon" text and
 * the way back to the league. Each section's task replaces it with the real page.
 */
export function LeagueSectionPage({ section }: LeagueSectionPageProps) {
  const { t } = useTranslation();
  const league = useLeague();
  const title = t(LEAGUE_SECTION_LABEL_KEYS[section]);
  useDocumentTitle(title, t('app.name'));

  return (
    <Container>
      <h1>{title}</h1>
      <p>{t('leagues.placeholder.description')}</p>
      <Link to={leaguePath(league.id)} className="btn btn-outline-primary btn-lg">
        {t('leagues.placeholder.back')}
      </Link>
    </Container>
  );
}
