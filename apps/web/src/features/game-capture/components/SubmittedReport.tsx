import type { GameReportResponse, GameResponse } from '@baseball-tournaments/contracts/baseball';
import { leagueDateTimeOf } from '@baseball-tournaments/contracts/baseball';
import type { RefObject } from 'react';

import { formatCalendarDate } from '../../../core/dates/calendar-date';
import { useTranslation } from '../../../core/i18n/use-translation';
import { Notice } from '../../../core/ui/Notice';
import { summaryOfReport } from '../game-capture-form';
import { ReportSummary } from './ReportSummary';

export interface SubmittedReportProps {
  game: Pick<GameResponse, 'home' | 'away'>;
  /** The submitted version. */
  report: GameReportResponse;
  /** Set right after the submission: the notice receives the focus, so it is read at once. */
  focusRef?: RefObject<HTMLDivElement | null>;
}

/**
 * The read-only page of a submitted result: when it was sent ("Enviado a revisión el …", on the league's
 * wall clock), what was sent and what happens next. A live region, so the submission is announced.
 */
export function SubmittedReport({ game, report, focusRef }: SubmittedReportProps) {
  const { t, locale } = useTranslation();
  const at = leagueDateTimeOf(new Date(report.submittedAt ?? report.updatedAt));
  return (
    <div ref={focusRef} tabIndex={-1} role="status">
      <Notice variant="success">
        <p className="fw-semibold mb-1">
          {t('gameCapture.submitted.at', { date: formatCalendarDate(at.date, locale), time: at.time })}
        </p>
        <p className="mb-0">{t('gameCapture.submitted.help')}</p>
      </Notice>
      <ReportSummary game={game} summary={summaryOfReport(report, game.home.entryId)} />
    </div>
  );
}
