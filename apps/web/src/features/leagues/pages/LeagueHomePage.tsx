import Container from 'react-bootstrap/Container';
import { Link } from 'react-router';

import { useTranslation } from '../../../core/i18n/use-translation';
import { useDocumentTitle } from '../../../core/routing/use-document-title';
import { useLeague } from '../league-context';
import { LEAGUE_SECTION_LABEL_KEYS, LEAGUE_SECTIONS, leaguePath } from '../league-paths';

/** Home of a league: its name and the way to each of its sections. */
export function LeagueHomePage() {
  const { t } = useTranslation();
  const league = useLeague();
  const name = league.name ?? t('leagues.home.fallbackName');
  useDocumentTitle(name, t('app.name'));

  return (
    <Container>
      <h1 className="text-break">{name}</h1>
      <p>{t('leagues.home.description')}</p>
      <nav aria-label={t('leagues.home.sections')}>
        <ul className="list-group">
          {LEAGUE_SECTIONS.map((section) => (
            <li key={section} className="list-group-item p-0">
              <Link to={leaguePath(league.id, section)} className="d-block px-3 py-3">
                {t(LEAGUE_SECTION_LABEL_KEYS[section])}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
    </Container>
  );
}
