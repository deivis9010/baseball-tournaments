import type { GameSide } from '@baseball-tournaments/contracts/baseball';
import Form from 'react-bootstrap/Form';

import { useTranslation } from '../../../core/i18n/use-translation';

export interface TiebreakFieldsProps {
  /** Base of the ids; the radio of each side is `${idBase}-home` and `${idBase}-away`, so a page can focus it. */
  idBase: string;
  home: GameSide;
  away: GameSide;
  /** The team entry chosen as the coin-toss winner, `''` until chosen. */
  winnerEntryId: string;
  /** Whether to say that no winner is chosen yet. */
  missing: boolean;
  onWinner: (entryId: string) => void;
}

/**
 * Who won the coin toss of a tie: a fieldset with its legend and help and one radio per team (44 px rows).
 * The page shows it only while the runs are equal.
 */
export function TiebreakFields({ idBase, home, away, winnerEntryId, missing, onWinner }: TiebreakFieldsProps) {
  const { t } = useTranslation();
  return (
    <fieldset className="mb-4" aria-describedby={`${idBase}-help${missing ? ` ${idBase}-error` : ''}`}>
      <legend className="h4">{t('gameCapture.tie.legend')}</legend>
      <p id={`${idBase}-help`} className="mb-2">
        {t('gameCapture.tie.help')}
      </p>
      {missing ? (
        <p id={`${idBase}-error`} className="text-danger fw-semibold mb-2">
          {t('gameCapture.tie.missing')}
        </p>
      ) : null}
      {(
        [
          ['home', home],
          ['away', away],
        ] as const
      ).map(([key, side]) => (
        <Form.Check
          key={key}
          type="radio"
          name={`${idBase}-winner`}
          id={`${idBase}-${key}`}
          className="capture-winner"
          checked={winnerEntryId === side.entryId}
          onChange={() => {
            onWinner(side.entryId);
          }}
          label={<span className="text-break">{t('gameCapture.tie.winner', { team: side.team.name })}</span>}
        />
      ))}
    </fieldset>
  );
}
