import type { TournamentSettings } from '@baseball-tournaments/contracts/baseball';
import { useId } from 'react';

import { useTranslation } from '../../../core/i18n/use-translation';
import {
  formatSettingValue,
  SETTING_GROUP_TEXTS,
  SETTING_GROUPS,
  SETTING_NAME_TEXTS,
} from '../tournament-settings-labels';

export interface TournamentSettingsSummaryProps {
  settings: TournamentSettings;
}

/** The settings of a tournament read-only, in the groups of the form, each value written for people. */
export function TournamentSettingsSummary({ settings }: TournamentSettingsSummaryProps) {
  const { t } = useTranslation();
  const id = useId();
  return (
    <section aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`}>{t('tournaments.settings.currentTitle')}</h2>
      {SETTING_GROUPS.map((group) => (
        <section key={group.key} aria-labelledby={`${id}-${group.key}`} className="mb-3">
          <h3 id={`${id}-${group.key}`} className="h5">
            {t(SETTING_GROUP_TEXTS[group.key])}
          </h3>
          <dl className="mb-0">
            {group.settings.map((setting) => (
              <div key={setting} className="mb-2">
                <dt>{t(SETTING_NAME_TEXTS[setting])}</dt>
                <dd className="mb-0 text-break">{formatSettingValue(setting, settings[setting], t)}</dd>
              </div>
            ))}
          </dl>
        </section>
      ))}
    </section>
  );
}
