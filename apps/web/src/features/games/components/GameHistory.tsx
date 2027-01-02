import type { GameChange } from '@baseball-tournaments/contracts/baseball';

import { formatCalendarDate } from '../../../core/dates/calendar-date';
import { useTranslation } from '../../../core/i18n/use-translation';
import {
  GAME_CHANGE_FIELD_TEXTS,
  GAME_RESULT_REASON_TEXTS,
  GAME_STATUS_TEXTS,
  type GameNames,
  groupGameChanges,
  isGameResultChangeReason,
  isGameStatus,
  leagueDateTimeOfInstant,
} from '../game-labels';

export interface GameHistoryProps {
  history: readonly GameChange[];
  /** Names of the teams and venues the screen knows, to write the ids for people. */
  names: GameNames;
}

/**
 * The changes of one game, visible to every member of the league: a disclosure ("Historial de cambios
 * (n)") with one item per edit, newest first, each with when it was made, every field before and after
 * (status by name, start on the league's wall clock, teams and venues by name, or a generic text when the screen does
 * not know the id, the score of a corrected result as `5-3`) and the reason (a code of the result flow, written by the app, in words). Who made the change is not shown: the API does not send it. Nothing
 * is drawn for a game that never changed.
 */
export function GameHistory({ history, names }: GameHistoryProps) {
  const { t, locale } = useTranslation();
  if (history.length === 0) {
    return null;
  }

  function leagueTime(instant: string): string {
    const wall = leagueDateTimeOfInstant(instant);
    return wall === undefined
      ? t('games.history.unknownTime')
      : t('games.history.dateTime', { date: formatCalendarDate(wall.date, locale), time: wall.time });
  }

  function valueText(change: GameChange, value: string): string {
    switch (change.field) {
      case 'startsAt':
        return leagueTime(value);
      case 'venueId':
        return names.venues.get(value) ?? t('games.history.unknownVenue');
      case 'homeEntryId':
      case 'awayEntryId':
        return names.teams.get(value) ?? t('games.history.unknownTeam');
      case 'status':
        return isGameStatus(value) ? t(GAME_STATUS_TEXTS[value]) : t('games.history.unknownStatus');
      case 'result':
        // The score as stored (`5-3`, home first): digits and a hyphen read the same in every language.
        return value;
    }
  }

  const groups = groupGameChanges(history);
  return (
    <details className="game-history mt-2">
      <summary className="game-history-summary">{t('games.history.title', { count: groups.length })}</summary>
      <ol className="list-unstyled mb-0 mt-2">
        {groups.map((group) => (
          <li key={`${group.at}-${group.reason}`} className="game-history-item">
            <p className="mb-1 small text-body-secondary">
              <time dateTime={group.at}>{leagueTime(group.at)}</time>
            </p>
            <dl className="mb-0">
              {group.changes.map((change) => (
                <div key={change.field} className="mb-1">
                  <dt className="fw-semibold">{t(GAME_CHANGE_FIELD_TEXTS[change.field])}</dt>
                  <dd className="mb-0 text-break">
                    {t('games.history.fromTo', {
                      from: valueText(change, change.from),
                      to: valueText(change, change.to),
                    })}
                  </dd>
                </div>
              ))}
              <div>
                <dt className="d-inline">{t('games.history.reason')}</dt>{' '}
                <dd className="d-inline text-break">
                  {/* The result flow writes a code, not a person's text: it is shown translated. */}
                  {isGameResultChangeReason(group.reason) ? t(GAME_RESULT_REASON_TEXTS[group.reason]) : group.reason}
                </dd>
              </div>
            </dl>
          </li>
        ))}
      </ol>
    </details>
  );
}
