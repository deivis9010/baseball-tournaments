import Badge from 'react-bootstrap/Badge';
import { Link } from 'react-router';

import { useTranslation } from '../../../core/i18n/use-translation';
import { leaguePath } from '../league-paths';

/** A league the account may open, as the picker lists it. */
export interface LeagueLink {
  readonly id: string;
  readonly name: string;
  /** Inactive leagues keep their data; the badge says so in text, not only in color. */
  readonly inactive?: boolean;
}

export interface LeagueLinkListProps {
  leagues: readonly LeagueLink[];
}

/** Leagues as a list of links to their homes, each a full-width target of at least 44 px. */
export function LeagueLinkList({ leagues }: LeagueLinkListProps) {
  const { t } = useTranslation();

  if (leagues.length === 0) {
    return <p>{t('leagues.picker.empty')}</p>;
  }

  return (
    <ul className="list-group">
      {leagues.map((league) => (
        <li key={league.id} className="list-group-item p-0">
          <Link
            to={leaguePath(league.id)}
            className="d-flex align-items-center justify-content-between gap-2 px-3 py-3 text-break"
          >
            <span>{league.name}</span>
            {/* The space keeps the accessible name readable ("League Inactive"); flex hides it. */}{' '}
            {league.inactive === true ? <Badge bg="secondary">{t('leagues.picker.inactive')}</Badge> : null}
          </Link>
        </li>
      ))}
    </ul>
  );
}
