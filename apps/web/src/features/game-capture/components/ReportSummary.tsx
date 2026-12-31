import type { GameResponse } from '@baseball-tournaments/contracts/baseball';

import { useTranslation } from '../../../core/i18n/use-translation';
import type { ReportSummaryValues } from '../game-capture-form';

export interface ReportSummaryProps {
  game: Pick<GameResponse, 'home' | 'away'>;
  summary: ReportSummaryValues;
}

/** The result in a few lines, as the scorer confirms it and then reads it once submitted. */
export function ReportSummary({ game, summary }: ReportSummaryProps) {
  const { t } = useTranslation();
  const home = game.home.team.name;
  const away = game.away.team.name;
  const coinTossTeam =
    summary.coinTossWinnerEntryId === undefined
      ? undefined
      : summary.coinTossWinnerEntryId === game.home.entryId
        ? home
        : away;
  return (
    <ul className="list-unstyled mb-3">
      <li className="fw-semibold text-break">
        {t('gameCapture.submit.score', { away, awayRuns: summary.awayRuns, home, homeRuns: summary.homeRuns })}
      </li>
      <li>{t('gameCapture.submit.innings', { innings: summary.innings })}</li>
      {coinTossTeam === undefined ? null : (
        <li className="text-break">{t('gameCapture.submit.coinToss', { team: coinTossTeam })}</li>
      )}
      <li className="text-break">
        {t('gameCapture.submit.players', {
          home,
          homeCount: summary.homeCount,
          away,
          awayCount: summary.awayCount,
        })}
      </li>
    </ul>
  );
}
