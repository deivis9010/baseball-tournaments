import '../rosters.css';

import type { RosterEntryResponse } from '@baseball-tournaments/contracts/baseball';
import Badge from 'react-bootstrap/Badge';

import { useTranslation } from '../../../core/i18n/use-translation';
import { ActionButton } from '../../../core/ui/ActionButton';
import { POSITION_TEXTS, ROSTER_STATUS_BADGES, ROSTER_STATUS_TEXTS } from '../roster-labels';

export interface RosterEntryItemProps {
  entry: RosterEntryResponse;
  /** Offers "add CURP" for a player without one (board or the team's manager). */
  onAddCurp?: (target: RosterCurpTarget) => void;
}

/** The player whose first CURP is added from the roster. */
export interface RosterCurpTarget {
  readonly playerId: string;
  readonly name: string;
}

/**
 * One player of the roster: the number in a large tabular figure, the name, the positions and the status
 * as a badge with its text (the color is never the only sign). A player without a CURP shows it in text,
 * and a writer may add it. An entry whose player the API does not name (linked by CURP, before the board
 * approves it) says so instead of a name.
 */
export function RosterEntryItem({ entry, onAddCurp }: RosterEntryItemProps) {
  const { t } = useTranslation();
  const { player, playerId } = entry;
  const name = player === null ? t('rosters.hiddenPlayer') : `${player.firstName} ${player.lastName}`;
  const positions =
    entry.positions.length === 0
      ? t('rosters.noPositions')
      : entry.positions.map((position) => t(POSITION_TEXTS[position])).join(', ');

  return (
    <li className="list-group-item py-3">
      <div className="d-flex align-items-start gap-3">
        <span className="roster-number fw-bold">
          <span aria-hidden="true">{entry.number}</span>
          <span className="visually-hidden">{t('rosters.numberLabel', { number: entry.number })}</span>
        </span>
        <div className="flex-grow-1 min-w-0">
          <div className="d-flex flex-wrap align-items-center gap-2">
            <span className="fw-semibold text-break">{name}</span>{' '}
            <Badge bg={ROSTER_STATUS_BADGES[entry.status]} text={entry.status === 'provisional' ? 'dark' : undefined}>
              {t(ROSTER_STATUS_TEXTS[entry.status])}
            </Badge>{' '}
            {player === null || player.hasCurp ? null : (
              <Badge bg="light" text="dark" className="border">
                {t('rosters.noCurp')}
              </Badge>
            )}
          </div>
          <p className="mb-0 small text-body-secondary">{positions}</p>
          {player === null ? <p className="mb-0 small text-body-secondary">{t('rosters.hiddenPlayerHelp')}</p> : null}
          {onAddCurp !== undefined && player !== null && playerId !== null && !player.hasCurp && entry.active ? (
            <ActionButton
              icon="key"
              className="mt-2"
              aria-label={t('rosters.addCurpFor', { name })}
              onClick={() => {
                onAddCurp({ playerId, name });
              }}
            >
              {t('rosters.addCurp')}
            </ActionButton>
          ) : null}
        </div>
      </div>
    </li>
  );
}
