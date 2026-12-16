import {
  GAME_TIEBREAK_METHODS,
  type JsonValue,
  type SettingsChange,
  SPORTS,
  TOURNAMENT_STATUSES,
  type TournamentResponse,
  type TournamentSettings,
} from '@baseball-tournaments/contracts/baseball';

const KNOWN_STATUSES: readonly string[] = Object.values(TOURNAMENT_STATUSES);
const KNOWN_SPORTS: readonly string[] = Object.values(SPORTS);
const KNOWN_TIEBREAK_METHODS: readonly string[] = Object.values(GAME_TIEBREAK_METHODS);

/** Every setting of `TournamentSettings`; a key missing here fails typecheck. */
const SETTING_KEYS = {
  minAppearances: true,
  oneCategoryPerSeason: true,
  rosterDeadline: true,
  transfersPerPlayer: true,
  forfeitRuns: true,
  forfeitCredit: true,
  rainMinInnings: true,
  innings: true,
  gameTiebreak: true,
  standingsTiebreakers: true,
} as const satisfies Readonly<Record<keyof TournamentSettings, true>>;

const KNOWN_SETTING_KEYS: readonly string[] = Object.keys(SETTING_KEYS);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isOptionalNumber(value: unknown): boolean {
  return value === undefined || typeof value === 'number';
}

/** Narrows an untrusted value to a value that survives a JSON round trip (no `undefined`, functions...). */
export function isJsonValue(value: unknown): value is JsonValue {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') {
    return true;
  }
  if (typeof value === 'number') {
    return Number.isFinite(value);
  }
  if (Array.isArray(value)) {
    return value.every((item: unknown) => isJsonValue(item));
  }
  return isRecord(value) && Object.values(value).every((item) => isJsonValue(item));
}

/** Narrows an untrusted value to `TournamentSettings`. An unknown tie-break method fails it. */
export function isTournamentSettings(value: unknown): value is TournamentSettings {
  if (!isRecord(value)) {
    return false;
  }
  const {
    minAppearances,
    oneCategoryPerSeason,
    rosterDeadline,
    transfersPerPlayer,
    forfeitRuns,
    forfeitCredit,
    rainMinInnings,
    innings,
    gameTiebreak,
    standingsTiebreakers,
  } = value;
  return (
    typeof minAppearances === 'number' &&
    typeof oneCategoryPerSeason === 'boolean' &&
    isRecord(rosterDeadline) &&
    typeof rosterDeadline.days === 'number' &&
    typeof rosterDeadline.time === 'string' &&
    typeof transfersPerPlayer === 'number' &&
    typeof forfeitRuns === 'number' &&
    typeof forfeitCredit === 'boolean' &&
    isOptionalNumber(rainMinInnings) &&
    isOptionalNumber(innings) &&
    isRecord(gameTiebreak) &&
    typeof gameTiebreak.method === 'string' &&
    KNOWN_TIEBREAK_METHODS.includes(gameTiebreak.method) &&
    isOptionalNumber(gameTiebreak.maxExtraInnings) &&
    Array.isArray(standingsTiebreakers) &&
    standingsTiebreakers.every((item: unknown) => typeof item === 'string')
  );
}

/** Narrows an untrusted value to one `SettingsChange` of the history. An unknown setting fails it. */
export function isSettingsChange(value: unknown): value is SettingsChange {
  if (!isRecord(value)) {
    return false;
  }
  const { at, actorId, field, from, to, reason } = value;
  return (
    typeof at === 'string' &&
    typeof actorId === 'string' &&
    typeof field === 'string' &&
    KNOWN_SETTING_KEYS.includes(field) &&
    isJsonValue(from) &&
    isJsonValue(to) &&
    typeof reason === 'string'
  );
}

/**
 * Narrows an untrusted value to a `TournamentResponse`, its settings and change history included. An
 * unknown status or sport fails it.
 */
export function isTournamentResponse(value: unknown): value is TournamentResponse {
  if (!isRecord(value)) {
    return false;
  }
  const {
    id,
    leagueId,
    seasonId,
    categoryId,
    name,
    slug,
    sport,
    status,
    startsOn,
    endsOn,
    settings,
    changeHistory,
    createdAt,
    updatedAt,
  } = value;
  return (
    typeof id === 'string' &&
    id !== '' &&
    typeof leagueId === 'string' &&
    typeof seasonId === 'string' &&
    typeof categoryId === 'string' &&
    typeof name === 'string' &&
    typeof slug === 'string' &&
    typeof sport === 'string' &&
    KNOWN_SPORTS.includes(sport) &&
    typeof status === 'string' &&
    KNOWN_STATUSES.includes(status) &&
    typeof startsOn === 'string' &&
    typeof endsOn === 'string' &&
    isTournamentSettings(settings) &&
    Array.isArray(changeHistory) &&
    changeHistory.every((change: unknown) => isSettingsChange(change)) &&
    typeof createdAt === 'string' &&
    typeof updatedAt === 'string'
  );
}
