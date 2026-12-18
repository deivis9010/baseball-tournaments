import type { SettingsChange } from '@baseball-tournaments/contracts/baseball';
import { useId } from 'react';

import { formatInstant } from '../../../core/dates/instant';
import { useTranslation } from '../../../core/i18n/use-translation';
import { formatSettingValue, newestChangesFirst, SETTING_NAME_TEXTS } from '../tournament-settings-labels';

export interface TournamentSettingsHistoryProps {
  history: readonly SettingsChange[];
}

/**
 * The change history of the settings, newest first: when, which setting, its value before and after
 * (written for people) and the reason. Who made the change is not shown: the API sends only an opaque
 * account id.
 */
export function TournamentSettingsHistory({ history }: TournamentSettingsHistoryProps) {
  const { t, locale } = useTranslation();
  const id = useId();
  const changes = newestChangesFirst(history);
  return (
    <section aria-labelledby={`${id}-title`} className="mt-4">
      <h2 id={`${id}-title`}>{t('tournaments.settings.history.title')}</h2>
      {changes.length === 0 ? (
        <p>{t('tournaments.settings.history.empty')}</p>
      ) : (
        <ol className="list-group mb-3" aria-labelledby={`${id}-title`}>
          {changes.map((change, index) => (
            <li key={`${change.at}-${change.field}-${String(index)}`} className="list-group-item py-3">
              <p className="mb-1 small text-body-secondary">
                <time dateTime={change.at}>{formatInstant(change.at, locale)}</time>
              </p>
              <p className="mb-1 fw-semibold">{t(SETTING_NAME_TEXTS[change.field])}</p>
              <dl className="mb-0">
                <div>
                  <dt className="d-inline">{t('tournaments.settings.history.before')}</dt>{' '}
                  <dd className="d-inline text-break">{formatSettingValue(change.field, change.from, t)}</dd>
                </div>
                <div>
                  <dt className="d-inline">{t('tournaments.settings.history.after')}</dt>{' '}
                  <dd className="d-inline text-break">{formatSettingValue(change.field, change.to, t)}</dd>
                </div>
                <div>
                  <dt className="d-inline">{t('tournaments.settings.history.reason')}</dt>{' '}
                  <dd className="d-inline text-break">{change.reason}</dd>
                </div>
              </dl>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
