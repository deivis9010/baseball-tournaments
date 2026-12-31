import type { GameReportParticipant, GameSide } from '@baseball-tournaments/contracts/baseball';
import { useId } from 'react';

import { useTranslation } from '../../../core/i18n/use-translation';

export interface ReviewParticipantsProps {
  /** "Local" or "Visitante". */
  role: string;
  side: GameSide;
  participants: readonly GameReportParticipant[];
}

/** The players one team had in the submitted report: team number, name and the number on the sheet. */
export function ReviewParticipants({ role, side, participants }: ReviewParticipantsProps) {
  const { t } = useTranslation();
  const headingId = useId();
  return (
    <section aria-labelledby={headingId} className="mb-4">
      <h2 id={headingId} className="h5 text-break">
        {t('gameReview.players.legend', { side: role, team: side.team.name })}
      </h2>
      <p className="small text-body-secondary mb-2">{t('gameReview.players.count', { count: participants.length })}</p>
      {participants.length === 0 ? (
        <p className="list-empty">{t('gameReview.players.empty')}</p>
      ) : (
        <ul className="list-group review-players">
          {participants.map((participant) => (
            <li key={participant.rosterEntryId} className="list-group-item">
              <span className="text-break">
                {t('gameReview.players.player', {
                  number: participant.number,
                  name:
                    participant.player === null
                      ? t('gameReview.players.hiddenPlayer')
                      : `${participant.player.firstName} ${participant.player.lastName}`,
                })}
              </span>
              {participant.sheetNumber === undefined ? null : (
                <span className="d-block small text-body-secondary">
                  {t('gameReview.players.sheetNumber', { sheetNumber: participant.sheetNumber })}
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
