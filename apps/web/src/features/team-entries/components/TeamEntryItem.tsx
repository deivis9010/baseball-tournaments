import type { TeamEntryResponse } from '@baseball-tournaments/contracts/baseball';

import { Link } from 'react-router';

import { formatCalendarDate } from '../../../core/dates/calendar-date';
import { useTranslation } from '../../../core/i18n/use-translation';
import { ColorSwatch } from '../../teams/components/ColorSwatch';
import { hexColorOf } from '../../teams/team-form';

export interface TeamEntryItemProps {
  entry: TeamEntryResponse;
  /** Path of the team's roster, for an account that may read it; absent hides the link. */
  rosterHref?: string;
}

/**
 * One registered team: the same look as a team of the league (`.team-item`: a bar in its primary color
 * and its colors as swatches named in text), its name, slug and the registration date, and a link to its
 * roster for whoever may read it. Withdrawing a team comes later.
 */
export function TeamEntryItem({ entry, rosterHref }: TeamEntryItemProps) {
  const { t, locale } = useTranslation();
  const { team } = entry;
  // The left bar takes the team's primary color; an invalid value leaves the neutral border.
  const primaryHex = hexColorOf(team.colors.primary);

  return (
    <li className="list-group-item team-item py-3" style={primaryHex ? { borderLeftColor: primaryHex } : undefined}>
      <div className="d-flex flex-wrap align-items-center gap-2">
        <ColorSwatch color={team.colors.primary} labelKey="teams.primaryColor" />
        <ColorSwatch color={team.colors.secondary} labelKey="teams.secondaryColor" />
        <span className="fw-semibold text-break team-item-name">{team.name}</span>
      </div>
      <p className="mb-0 small text-body-secondary text-break">
        {team.slug} · {t('teamEntries.joinedOn', { date: formatCalendarDate(entry.joinedOn, locale) })}
      </p>
      {rosterHref === undefined ? null : (
        <Link to={rosterHref} className="d-inline-block py-2">
          {t('teamEntries.roster')}
          <span className="visually-hidden"> {team.name}</span>
        </Link>
      )}
    </li>
  );
}
