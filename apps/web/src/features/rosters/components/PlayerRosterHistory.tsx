import type { PlayerRosterHistoryItem } from '@baseball-tournaments/contracts/baseball';
import { useId } from 'react';
import Badge from 'react-bootstrap/Badge';
import Card from 'react-bootstrap/Card';

import { type Loader, useLoad } from '../../../core/http/use-load';
import { useTranslation } from '../../../core/i18n/use-translation';
import { ActionButton } from '../../../core/ui/ActionButton';
import { ErrorAlert } from '../../../core/ui/ErrorAlert';
import { LoadingStatus } from '../../../core/ui/LoadingStatus';
import { rosterDatesText } from '../roster-dates';
import { ROSTER_STATUS_BADGES, ROSTER_STATUS_TEXTS } from '../roster-labels';

export interface PlayerRosterHistoryProps {
  /** Loads the player's history (newest first); the API leaves out what the account may not see. */
  load: Loader<PlayerRosterHistoryItem[]>;
}

/**
 * A player's roster history on the player's page: each tournament and team the player was proposed to,
 * with the number, the status (badge with its text), the dates on the team and the reason the team was
 * given. A manager only gets its own teams' entries, so the list may be empty for it.
 */
export function PlayerRosterHistory({ load }: PlayerRosterHistoryProps) {
  const { t, locale } = useTranslation();
  const { state, retry } = useLoad(load);
  const id = useId();

  return (
    <Card as="section" aria-labelledby={`${id}-title`} className="mt-4">
      <Card.Body>
        <h2 id={`${id}-title`} className="h4">
          {t('rosters.playerHistory.title')}
        </h2>
        {state.status === 'loading' ? <LoadingStatus label={t('rosters.playerHistory.loading')} /> : null}
        {state.status === 'failed' ? (
          <>
            <ErrorAlert error={state.error} />
            <ActionButton icon="refresh" onClick={retry}>
              {t('rosters.playerHistory.retry')}
            </ActionButton>
          </>
        ) : null}
        {state.status === 'loaded' && state.data.length === 0 ? (
          <p className="mb-0 text-body-secondary">{t('rosters.playerHistory.empty')}</p>
        ) : null}
        {state.status === 'loaded' && state.data.length > 0 ? (
          <ul className="list-group list-group-flush" aria-labelledby={`${id}-title`}>
            {state.data.map((item) => {
              const dates = rosterDatesText(item, locale, t);
              return (
                <li key={item.id} className="list-group-item px-0">
                  <div className="d-flex flex-wrap align-items-center gap-2">
                    <span className="fw-semibold text-break">
                      {t('rosters.playerHistory.team', { team: item.team.name, number: item.number })}
                    </span>{' '}
                    <Badge
                      bg={ROSTER_STATUS_BADGES[item.status]}
                      text={item.status === 'provisional' ? 'dark' : undefined}
                    >
                      {t(ROSTER_STATUS_TEXTS[item.status])}
                    </Badge>
                  </div>
                  <p className="mb-0 small text-break">
                    {t('rosters.playerHistory.tournament', { name: item.tournament.name })}
                  </p>
                  {dates === null ? null : <p className="mb-0 small text-body-secondary">{dates}</p>}
                  {item.rejectionReason === null ? null : (
                    <p className="mb-0 small text-break">
                      {t('rosters.rejectionReason', { reason: item.rejectionReason })}
                    </p>
                  )}
                  {item.releaseReason === null ? null : (
                    <p className="mb-0 small text-break">
                      {t('rosters.releaseReason', { reason: item.releaseReason })}
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
        ) : null}
      </Card.Body>
    </Card>
  );
}
