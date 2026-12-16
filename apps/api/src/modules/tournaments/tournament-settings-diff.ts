import type {
  JsonValue,
  TournamentSettings,
  TournamentSettingsChanges,
} from '@baseball-tournaments/contracts/baseball';
import type { AppError } from '../../common/errors/app-error';
import { atLeastOneFieldError } from '../../common/validation/at-least-one-field';

/** Every key of `TournamentSettings`, in the order a change request lists its changes. */
export const SETTINGS_KEYS = [
  'minAppearances',
  'oneCategoryPerSeason',
  'rosterDeadline',
  'transfersPerPlayer',
  'forfeitRuns',
  'forfeitCredit',
  'rainMinInnings',
  'innings',
  'gameTiebreak',
  'standingsTiebreakers',
] as const satisfies readonly (keyof TournamentSettings)[];

/** One setting that really changes: its previous and new value as JSON, `null` when absent. */
export interface SettingsChangeDraft {
  readonly field: keyof TournamentSettings;
  readonly from: JsonValue;
  readonly to: JsonValue;
}

/**
 * The settings of `changes` that really change `current`, in `SETTINGS_KEYS` order. Each setting is
 * compared whole and deeply: the key order of an object does not matter, the order of
 * `standingsTiebreakers` does. An absent key keeps the setting; `null` removes an optional one, so
 * `to` is `null`; `from` is `null` when the setting was not set. Pure: no clock, no database.
 */
export function diffSettings(current: TournamentSettings, changes: TournamentSettingsChanges): SettingsChangeDraft[] {
  return SETTINGS_KEYS.flatMap((field) => {
    const next = changes[field];
    if (next === undefined) return [];
    const from = toJson(current[field]);
    const to = toJson(next);
    return jsonEquals(from, to) ? [] : [{ field, from, to }];
  });
}

/**
 * 400 VALIDATION_FAILED with `atLeastOneField` on every `changes.<setting>`: the request changes no
 * setting, either because `changes` is empty or because every value equals the current one.
 */
export function noSettingChanges(): AppError {
  return atLeastOneFieldError(SETTINGS_KEYS.map((key) => `changes.${key}`));
}

/** A setting value as JSON: `undefined` (absent) becomes `null` and object keys set to `undefined` are dropped. */
function toJson(value: unknown): JsonValue {
  if (value === undefined || value === null) return null;
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return value;
  if (Array.isArray(value)) return value.map((item: unknown) => toJson(item));
  if (typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value)
        .filter(([, item]: [string, unknown]) => item !== undefined)
        .map(([key, item]: [string, unknown]) => [key, toJson(item)]),
    );
  }
  return null;
}

/** Deep equality of two JSON values: arrays in order, objects by their keys in any order. */
function jsonEquals(left: JsonValue, right: JsonValue): boolean {
  if (left === null || right === null || typeof left !== 'object' || typeof right !== 'object') {
    return left === right;
  }
  if (isJsonArray(left) || isJsonArray(right)) {
    return (
      isJsonArray(left) &&
      isJsonArray(right) &&
      left.length === right.length &&
      left.every((item, index) => jsonEquals(item, right[index] ?? null))
    );
  }
  const leftKeys = Object.keys(left);
  return (
    leftKeys.length === Object.keys(right).length &&
    leftKeys.every((key) => Object.hasOwn(right, key) && jsonEquals(left[key] ?? null, right[key] ?? null))
  );
}

function isJsonArray(value: JsonValue): value is readonly JsonValue[] {
  return Array.isArray(value);
}
