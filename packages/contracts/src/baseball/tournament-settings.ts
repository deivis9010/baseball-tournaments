/**
 * How a game tied after regulation is decided. Stable camelCase values: they are stored, so a value is
 * never renamed once released. Games never end tied.
 */
export const GAME_TIEBREAK_METHODS = {
  EXTRA_INNINGS: 'extraInnings',
  COIN_TOSS: 'coinToss',
  EXTRA_INNINGS_THEN_COIN: 'extraInningsThenCoin',
} as const;

export type GameTiebreakMethod = (typeof GAME_TIEBREAK_METHODS)[keyof typeof GAME_TIEBREAK_METHODS];

/** Tie-break of a game. `maxExtraInnings` caps extra innings; absent means no cap. */
export interface GameTiebreak {
  readonly method: GameTiebreakMethod;
  readonly maxExtraInnings?: number;
}

/**
 * Roster deadline relative to each game: `days` after the game day, at `time` (`HH:mm`) in the
 * league's time zone. Sunday games with `{ days: 2, time: '23:59' }` close on Tuesday at 23:59.
 */
export interface RosterDeadline {
  readonly days: number;
  readonly time: string;
}

/** Rules of one tournament that the board can change; every change is kept in `changeHistory`. */
export interface TournamentSettings {
  /** Appearances a player needs to be eligible for playoffs. */
  readonly minAppearances: number;
  /** When `true`, a player may play only one tournament (category) per season. */
  readonly oneCategoryPerSeason: boolean;
  readonly rosterDeadline: RosterDeadline;
  /** Team changes a player may make during the tournament. */
  readonly transfersPerPlayer: number;
  /** Runs credited to the winner of a forfeit (9-0). They do not count in standings tie-breakers. */
  readonly forfeitRuns: number;
  /** When `true`, a forfeit credits an appearance to the rest of the roster. */
  readonly forfeitCredit: boolean;
  /** Innings a rain-shortened game needs to count; absent until the league decides. */
  readonly rainMinInnings?: number;
  /** Regulation innings of a game; absent until the league decides. */
  readonly innings?: number;
  readonly gameTiebreak: GameTiebreak;
  /** Standings tie-breakers in order of use; empty until the league decides them. */
  readonly standingsTiebreakers: readonly string[];
}

/** Settings of a new tournament, as agreed in `docs/domain/rules.md`. */
export const DEFAULT_TOURNAMENT_SETTINGS = {
  minAppearances: 5,
  oneCategoryPerSeason: false,
  rosterDeadline: { days: 2, time: '23:59' },
  transfersPerPlayer: 0,
  forfeitRuns: 9,
  forfeitCredit: true,
  gameTiebreak: { method: GAME_TIEBREAK_METHODS.EXTRA_INNINGS_THEN_COIN },
  standingsTiebreakers: [],
} as const satisfies TournamentSettings;

/**
 * Limits of each setting, shared by the API DTO and the web form. Numbers are integers inside their
 * inclusive `min`/`max` range; `rosterDeadlineTime` is a 24-hour `HH:mm` time; `standingsTiebreakers`
 * has at most `maxItems` entries of at most `maxLength` characters.
 */
export const SETTINGS_LIMITS = {
  minAppearances: { min: 0, max: 50 },
  rosterDeadlineDays: { min: 0, max: 14 },
  rosterDeadlineTime: /^(?:[01]\d|2[0-3]):[0-5]\d$/,
  transfersPerPlayer: { min: 0, max: 10 },
  forfeitRuns: { min: 1, max: 11 },
  rainMinInnings: { min: 1, max: 9 },
  innings: { min: 1, max: 9 },
  maxExtraInnings: { min: 1, max: 10 },
  standingsTiebreakers: { maxItems: 10, maxLength: 64 },
} as const;

/** Most characters of the reason of a settings change. */
export const SETTINGS_CHANGE_REASON_MAX_LENGTH = 500;

/** A value that survives a JSON round trip, as stored in a settings change. */
export type JsonValue = string | number | boolean | null | readonly JsonValue[] | { readonly [key: string]: JsonValue };

/**
 * One change of one setting, kept in the tournament's `changeHistory` so the visible rules show the
 * date, the previous value and the reason.
 */
export interface SettingsChange {
  /** ISO 8601 instant in UTC. */
  readonly at: string;
  readonly actorId: string;
  readonly field: keyof TournamentSettings;
  /** `null` when the setting was not set before. */
  readonly from: JsonValue;
  /** `null` when the change removes the setting. */
  readonly to: JsonValue;
  /** Required, at most `SETTINGS_CHANGE_REASON_MAX_LENGTH` characters. */
  readonly reason: string;
}

/** Settings that are optional: `null` in `TournamentSettingsChanges` removes them. */
export type OptionalSettingKey = 'rainMinInnings' | 'innings';

/**
 * The settings a change request sends, each one whole (`rosterDeadline` and `gameTiebreak` as complete
 * objects). `null` removes an optional setting (`rainMinInnings`, `innings`); no other setting accepts it.
 */
export type TournamentSettingsChanges = Partial<Omit<TournamentSettings, OptionalSettingKey>> & {
  readonly [K in OptionalSettingKey]?: TournamentSettings[K] | null;
};

/**
 * Body of the change settings endpoint: the settings to change (at least one that really changes) and
 * why. The reason is trimmed and has 1 to `SETTINGS_CHANGE_REASON_MAX_LENGTH` characters.
 */
export interface UpdateTournamentSettingsRequest {
  readonly changes: TournamentSettingsChanges;
  readonly reason: string;
}
