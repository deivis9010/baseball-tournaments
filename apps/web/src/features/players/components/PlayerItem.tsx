import type { PlayerResponse } from '@baseball-tournaments/contracts/baseball';
import { Link } from 'react-router';

import { useTranslation } from '../../../core/i18n/use-translation';
import { ActionIcon } from '../../../core/ui/ActionIcon';
import { HANDEDNESS_TEXTS, playerFullName } from '../player-labels';

export interface PlayerItemProps {
  player: PlayerResponse;
  /** Address of the player's screen. */
  to: string;
}

/**
 * One player of the list: the whole row links to the player's screen. The known sides help to tell
 * apart two players with the same name.
 */
export function PlayerItem({ player, to }: PlayerItemProps) {
  const { t } = useTranslation();
  const sides = [
    ...(player.bats === undefined ? [] : [`${t('players.bats')}: ${t(HANDEDNESS_TEXTS[player.bats])}`]),
    ...(player.throws === undefined ? [] : [`${t('players.throws')}: ${t(HANDEDNESS_TEXTS[player.throws])}`]),
  ];
  return (
    <li className="list-group-item p-0">
      <Link to={to} className="d-flex align-items-center justify-content-between gap-2 px-3 py-3 text-decoration-none">
        <span className="text-break">
          <span className="d-block fw-semibold">{playerFullName(player)}</span>{' '}
          {sides.length === 0 ? null : <span className="d-block small text-body-secondary">{sides.join(' · ')}</span>}
        </span>
        <ActionIcon name="next" />
      </Link>
    </li>
  );
}
