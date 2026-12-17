import {
  GAME_TIEBREAK_METHODS,
  type GameTiebreakMethod,
  type SettingsChange,
  type TournamentSettings,
} from '@baseball-tournaments/contracts/baseball';

import type { TranslateFunction, TranslationKey } from '../../core/i18n/types';

/** Name of each setting, as the history and the read-only view show it. A setting without one fails typecheck. */
export const SETTING_NAME_TEXTS: Readonly<Record<keyof TournamentSettings, TranslationKey>> = {
  minAppearances: 'tournaments.settings.names.minAppearances',
  oneCategoryPerSeason: 'tournaments.settings.names.oneCategoryPerSeason',
  rosterDeadline: 'tournaments.settings.names.rosterDeadline',
  transfersPerPlayer: 'tournaments.settings.names.transfersPerPlayer',
  forfeitRuns: 'tournaments.settings.names.forfeitRuns',
  forfeitCredit: 'tournaments.settings.names.forfeitCredit',
  rainMinInnings: 'tournaments.settings.names.rainMinInnings',
  innings: 'tournaments.settings.names.innings',
  gameTiebreak: 'tournaments.settings.names.gameTiebreak',
  standingsTiebreakers: 'tournaments.settings.names.standingsTiebreakers',
};

/** Text of each game tie-break method. */
export const TIEBREAK_METHOD_TEXTS: Readonly<Record<GameTiebreakMethod, TranslationKey>> = {
  extraInnings: 'tournaments.settings.methods.extraInnings',
  coinToss: 'tournaments.settings.methods.coinToss',
  extraInningsThenCoin: 'tournaments.settings.methods.extraInningsThenCoin',
};

/** The settings in groups, as the form and the read-only view show them. */
export const SETTING_GROUPS = [
  { key: 'roster', settings: ['minAppearances', 'oneCategoryPerSeason', 'transfersPerPlayer', 'rosterDeadline'] },
  { key: 'games', settings: ['innings', 'rainMinInnings', 'gameTiebreak'] },
  { key: 'forfeits', settings: ['forfeitRuns', 'forfeitCredit'] },
  { key: 'standings', settings: ['standingsTiebreakers'] },
] as const satisfies readonly { key: string; settings: readonly (keyof TournamentSettings)[] }[];

export type SettingGroup = (typeof SETTING_GROUPS)[number]['key'];

export const SETTING_GROUP_TEXTS: Readonly<Record<SettingGroup, TranslationKey>> = {
  roster: 'tournaments.settings.groups.roster',
  games: 'tournaments.settings.groups.games',
  forfeits: 'tournaments.settings.groups.forfeits',
  standings: 'tournaments.settings.groups.standings',
};

const KNOWN_METHODS: readonly string[] = Object.values(GAME_TIEBREAK_METHODS);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isMethod(value: unknown): value is GameTiebreakMethod {
  return typeof value === 'string' && KNOWN_METHODS.includes(value);
}

function rosterDeadlineText(value: Record<string, unknown>, t: TranslateFunction): string | undefined {
  const { days, time } = value;
  if (typeof days !== 'number' || typeof time !== 'string') {
    return undefined;
  }
  if (days === 0) {
    return t('tournaments.settings.values.sameDay', { time });
  }
  return days === 1
    ? t('tournaments.settings.values.oneDay', { time })
    : t('tournaments.settings.values.days', { days, time });
}

function gameTiebreakText(value: Record<string, unknown>, t: TranslateFunction): string | undefined {
  const { method, maxExtraInnings } = value;
  if (!isMethod(method)) {
    return undefined;
  }
  const name = t(TIEBREAK_METHOD_TEXTS[method]);
  if (method === GAME_TIEBREAK_METHODS.COIN_TOSS) {
    return name;
  }
  return typeof maxExtraInnings === 'number'
    ? t('tournaments.settings.values.tiebreakCap', { method: name, max: maxExtraInnings })
    : t('tournaments.settings.values.tiebreakNoCap', { method: name });
}

function listText(value: readonly unknown[], t: TranslateFunction): string | undefined {
  if (value.length === 0) {
    return t('tournaments.settings.values.notDecided');
  }
  const items = value.filter((item): item is string => typeof item === 'string');
  return items.length === value.length
    ? items.map((item, index) => t('tournaments.settings.values.listItem', { n: index + 1, item })).join('; ')
    : undefined;
}

/**
 * A setting value written for people: yes/no for booleans, "3 days after the game, at 20:00" for the
 * roster deadline, the method and its cap for the game tie-break, a numbered list for the standings
 * tie-breakers, "not set" for an absent or `null` value. The value comes from the API (the history keeps
 * any JSON), so a shape the setting never has shows as "value not recognized".
 */
export function formatSettingValue(field: keyof TournamentSettings, value: unknown, t: TranslateFunction): string {
  if (value === null || value === undefined) {
    return t('tournaments.settings.values.notSet');
  }
  let text: string | undefined;
  switch (field) {
    case 'oneCategoryPerSeason':
    case 'forfeitCredit':
      text =
        typeof value === 'boolean'
          ? t(value ? 'tournaments.settings.values.yes' : 'tournaments.settings.values.no')
          : undefined;
      break;
    case 'rosterDeadline':
      text = isRecord(value) ? rosterDeadlineText(value, t) : undefined;
      break;
    case 'gameTiebreak':
      text = isRecord(value) ? gameTiebreakText(value, t) : undefined;
      break;
    case 'standingsTiebreakers':
      text = Array.isArray(value) ? listText(value, t) : undefined;
      break;
    default:
      text = typeof value === 'number' ? String(value) : undefined;
  }
  return text ?? t('tournaments.settings.values.unknown');
}

/**
 * The change history newest first. Changes saved together share their instant and keep their order
 * (the API's setting order). ISO instants in UTC sort as text.
 */
export function newestChangesFirst(history: readonly SettingsChange[]): SettingsChange[] {
  return [...history].sort((left, right) => (left.at < right.at ? 1 : left.at > right.at ? -1 : 0));
}
