import { DEFAULT_TOURNAMENT_SETTINGS } from '@baseball-tournaments/contracts/baseball';
import { describe, expect, it } from '@jest/globals';
import { plainToInstance } from 'class-transformer';
import { type ValidationError, validateSync } from 'class-validator';
import {
  CreateTournamentDto,
  toCreateTournamentInput,
} from '../../../../src/modules/tournaments/dto/create-tournament.dto';
import {
  ListTournamentsQueryDto,
  toTournamentListFilter,
} from '../../../../src/modules/tournaments/dto/list-tournaments-query.dto';
import { toTournamentResponse } from '../../../../src/modules/tournaments/dto/tournament-response.dto';
import {
  toUpdateTournamentInput,
  UpdateTournamentDto,
} from '../../../../src/modules/tournaments/dto/update-tournament.dto';
import {
  toChangeSettingsInput,
  UpdateTournamentSettingsDto,
} from '../../../../src/modules/tournaments/dto/update-tournament-settings.dto';
import { UpdateTournamentStatusDto } from '../../../../src/modules/tournaments/dto/update-tournament-status.dto';

const SEASON_ID = '665f1c2e8a1b2c3d4e5f6a72';
const CATEGORY_ID = '665f1c2e8a1b2c3d4e5f6a73';
const VALID = {
  seasonId: SEASON_ID,
  categoryId: CATEGORY_ID,
  name: 'Fake Tournament',
  slug: 'fake-tournament',
  startsOn: '2026-03-01',
  endsOn: '2026-07-31',
};

/** The failed constraints of `plain` as an instance of `type`, by field. */
function constraintsOf(type: new () => object, plain: object): Record<string, string[]> {
  const errors = validateSync(plainToInstance(type, plain));
  return Object.fromEntries(errors.map((error) => [error.property, Object.keys(error.constraints ?? {})]));
}

describe('CreateTournamentDto', () => {
  it('accepts a valid body, trims name and slug and lowercases the ids', () => {
    const dto = plainToInstance(CreateTournamentDto, {
      ...VALID,
      seasonId: SEASON_ID.toUpperCase(),
      name: '  Fake Tournament ',
      slug: ' fake-tournament ',
    });

    expect(validateSync(dto)).toEqual([]);
    expect(toCreateTournamentInput(dto)).toEqual(VALID);
  });

  it.each([
    [{ seasonId: 'fake-id' }, 'seasonId', 'isMongoId'],
    [{ categoryId: null }, 'categoryId', 'isMongoId'],
    [{ name: '   ' }, 'name', 'isNotEmpty'],
    [{ name: 'x'.repeat(81) }, 'name', 'maxLength'],
    [{ slug: 'Fake Slug' }, 'slug', 'matches'],
    [{ startsOn: '2026-3-1' }, 'startsOn', 'matches'],
    [{ endsOn: 20260731 }, 'endsOn', 'isString'],
  ])('rejects %j with %s %s', (override, field, constraint) => {
    expect(constraintsOf(CreateTournamentDto, { ...VALID, ...override })[field]).toContain(constraint);
  });

  it('lets a well-formed date that does not exist through to the business rule', () => {
    expect(constraintsOf(CreateTournamentDto, { ...VALID, startsOn: '2026-02-30' })).toEqual({});
  });
});

describe('UpdateTournamentDto', () => {
  it('maps only the defined fields, the category in lowercase', () => {
    const dto = plainToInstance(UpdateTournamentDto, { categoryId: CATEGORY_ID.toUpperCase(), endsOn: '2026-08-31' });

    expect(validateSync(dto)).toEqual([]);
    expect(toUpdateTournamentInput(dto)).toEqual({ categoryId: CATEGORY_ID, endsOn: '2026-08-31' });
  });

  it('maps every field', () => {
    const { seasonId: _seasonId, ...fields } = VALID;

    expect(toUpdateTournamentInput(plainToInstance(UpdateTournamentDto, fields))).toEqual(fields);
  });

  it('rejects null and a malformed date', () => {
    expect(constraintsOf(UpdateTournamentDto, { name: null }).name).toContain('isString');
    expect(constraintsOf(UpdateTournamentDto, { startsOn: '01/03/2026' }).startsOn).toContain('matches');
  });

  it('rejects a body without fields with atLeastOneField', () => {
    expect(() => toUpdateTournamentInput(plainToInstance(UpdateTournamentDto, {}))).toThrow(
      expect.objectContaining({ code: 'VALIDATION_FAILED' }),
    );
  });
});

describe('UpdateTournamentStatusDto', () => {
  it('accepts a known status and rejects another value', () => {
    expect(constraintsOf(UpdateTournamentStatusDto, { status: 'cancelled' })).toEqual({});
    expect(constraintsOf(UpdateTournamentStatusDto, { status: 'closed' }).status).toContain('isIn');
  });
});

describe('ListTournamentsQueryDto', () => {
  it('keeps only the filters present', () => {
    const query = plainToInstance(ListTournamentsQueryDto, { categoryId: CATEGORY_ID, status: 'draft' });

    expect(validateSync(query)).toEqual([]);
    expect(toTournamentListFilter(query)).toEqual({ categoryId: CATEGORY_ID, status: 'draft' });
    expect(toTournamentListFilter(plainToInstance(ListTournamentsQueryDto, { seasonId: SEASON_ID }))).toEqual({
      seasonId: SEASON_ID,
    });
  });

  it('rejects an invalid id and an unknown status', () => {
    expect(constraintsOf(ListTournamentsQueryDto, { seasonId: 'fake-id', status: 'closed' })).toEqual({
      seasonId: ['isMongoId'],
      status: ['isIn'],
    });
  });
});

describe('toTournamentResponse', () => {
  it('builds the public shape with instants as ISO strings', () => {
    const at = new Date('2026-02-01T12:00:00.000Z');

    const response = toTournamentResponse({
      ...VALID,
      id: '665f1c2e8a1b2c3d4e5f6a7b',
      leagueId: '665f1c2e8a1b2c3d4e5f6a70',
      sport: 'baseball',
      status: 'draft',
      settings: DEFAULT_TOURNAMENT_SETTINGS,
      changeHistory: [
        { at, actorId: '665f1c2e8a1b2c3d4e5f6a71', field: 'forfeitRuns', from: 9, to: 7, reason: 'Fake reason' },
      ],
      createdAt: at,
      updatedAt: at,
    });

    expect(response.changeHistory).toEqual([
      {
        at: '2026-02-01T12:00:00.000Z',
        actorId: '665f1c2e8a1b2c3d4e5f6a71',
        field: 'forfeitRuns',
        from: 9,
        to: 7,
        reason: 'Fake reason',
      },
    ]);
    expect(response.createdAt).toBe('2026-02-01T12:00:00.000Z');
  });
});

describe('UpdateTournamentSettingsDto', () => {
  const REASON = 'Fake reason';
  /** The options of the global ValidationPipe that matter here. */
  const PIPE_OPTIONS = { whitelist: true, forbidNonWhitelisted: true } as const;

  /** Failed constraints by dotted path, nested errors included (as the exception factory reports them). */
  function nestedConstraintsOf(plain: object): Record<string, string[]> {
    const collect = (errors: readonly ValidationError[], parent: string): [string, string[]][] =>
      errors.flatMap((error) => {
        const path = parent === '' ? error.property : `${parent}.${error.property}`;
        const own: [string, string[]][] = error.constraints ? [[path, Object.keys(error.constraints)]] : [];
        return [...own, ...collect(error.children ?? [], path)];
      });
    return Object.fromEntries(
      collect(validateSync(plainToInstance(UpdateTournamentSettingsDto, plain), PIPE_OPTIONS), ''),
    );
  }

  it('accepts every setting, trims the reason and the tie-breakers and maps plain copies', () => {
    const changes = {
      minAppearances: 4,
      oneCategoryPerSeason: true,
      rosterDeadline: { days: 1, time: '20:00' },
      transfersPerPlayer: 1,
      forfeitRuns: 7,
      forfeitCredit: false,
      rainMinInnings: null,
      innings: 7,
      gameTiebreak: { method: 'extraInnings', maxExtraInnings: 3 },
      standingsTiebreakers: [' headToHead ', 'runDifferential'],
    };
    const dto = plainToInstance(UpdateTournamentSettingsDto, { changes, reason: `  ${REASON} ` });

    expect(validateSync(dto, PIPE_OPTIONS)).toEqual([]);
    const input = toChangeSettingsInput(dto);
    expect(input).toEqual({
      changes: { ...changes, standingsTiebreakers: ['headToHead', 'runDifferential'] },
      reason: REASON,
    });
    expect(Object.getPrototypeOf(input.changes.rosterDeadline)).toBe(Object.prototype);
  });

  it('maps a game tie-break without a cap without the key', () => {
    const dto = plainToInstance(UpdateTournamentSettingsDto, {
      changes: { gameTiebreak: { method: 'coinToss' } },
      reason: REASON,
    });

    expect(toChangeSettingsInput(dto).changes).toStrictEqual({ gameTiebreak: { method: 'coinToss' } });
  });

  it.each([
    [{ forfeitRuns: 12 }, 'changes.forfeitRuns', 'max'],
    [{ minAppearances: 51 }, 'changes.minAppearances', 'max'],
    [{ transfersPerPlayer: -1 }, 'changes.transfersPerPlayer', 'min'],
    [{ innings: 1.5 }, 'changes.innings', 'isInt'],
    [{ rainMinInnings: 10 }, 'changes.rainMinInnings', 'max'],
    [{ forfeitCredit: 'yes' }, 'changes.forfeitCredit', 'isBoolean'],
    [{ rosterDeadline: { days: 2, time: '24:00' } }, 'changes.rosterDeadline.time', 'matches'],
    [{ rosterDeadline: { days: 15, time: '23:59' } }, 'changes.rosterDeadline.days', 'max'],
    [{ rosterDeadline: { days: 2 } }, 'changes.rosterDeadline.time', 'isString'],
    [{ gameTiebreak: { method: 'rockPaperScissors' } }, 'changes.gameTiebreak.method', 'isIn'],
    [{ gameTiebreak: { method: 'coinToss', maxExtraInnings: 0 } }, 'changes.gameTiebreak.maxExtraInnings', 'min'],
    [{ gameTiebreak: { method: 'coinToss', maxExtraInnings: null } }, 'changes.gameTiebreak.maxExtraInnings', 'isInt'],
    [
      { standingsTiebreakers: Array.from({ length: 11 }, (_, i) => `fake${String(i)}`) },
      'changes.standingsTiebreakers',
      'arrayMaxSize',
    ],
    [{ standingsTiebreakers: ['   '] }, 'changes.standingsTiebreakers', 'isNotEmpty'],
    [{ standingsTiebreakers: ['x'.repeat(65)] }, 'changes.standingsTiebreakers', 'maxLength'],
    [{ standingsTiebreakers: 'headToHead' }, 'changes.standingsTiebreakers', 'isArray'],
  ])('rejects changes %j with %s %s', (changes, path, constraint) => {
    expect(nestedConstraintsOf({ changes, reason: REASON })[path]).toContain(constraint);
  });

  it.each([
    'minAppearances',
    'oneCategoryPerSeason',
    'rosterDeadline',
    'transfersPerPlayer',
    'forfeitRuns',
    'forfeitCredit',
    'gameTiebreak',
    'standingsTiebreakers',
  ])('rejects null for the required setting %s', (setting) => {
    expect(nestedConstraintsOf({ changes: { [setting]: null }, reason: REASON })[`changes.${setting}`]).toBeDefined();
  });

  it('rejects unknown keys in changes and inside the nested settings', () => {
    const failed = nestedConstraintsOf({
      changes: {
        fakeSetting: 1,
        rosterDeadline: { days: 2, time: '23:59', fakeKey: 1 },
        gameTiebreak: { method: 'coinToss', fakeKey: 1 },
      },
      reason: REASON,
    });

    expect(failed['changes.fakeSetting']).toEqual(['whitelistValidation']);
    expect(failed['changes.rosterDeadline.fakeKey']).toEqual(['whitelistValidation']);
    expect(failed['changes.gameTiebreak.fakeKey']).toEqual(['whitelistValidation']);
  });

  it.each([
    [{ changes: { innings: 7 } }, 'reason'],
    [{ changes: { innings: 7 }, reason: '   ' }, 'reason'],
    [{ changes: { innings: 7 }, reason: 'x'.repeat(501) }, 'reason'],
    [{ reason: REASON }, 'changes'],
    [{ changes: null, reason: REASON }, 'changes'],
    [{ changes: [], reason: REASON }, 'changes'],
    [{ changes: { innings: 7 }, reason: REASON, changeHistory: [] }, 'changeHistory'],
    [{ changes: { innings: 7 }, reason: REASON, settings: {} }, 'settings'],
  ])('rejects %j on %s', (plain, path) => {
    expect(nestedConstraintsOf(plain)[path]).toBeDefined();
  });

  it('accepts a reason of 500 characters', () => {
    expect(nestedConstraintsOf({ changes: { innings: 7 }, reason: 'x'.repeat(500) })).toEqual({});
  });

  it('rejects empty changes with atLeastOneField', () => {
    const dto = plainToInstance(UpdateTournamentSettingsDto, { changes: {}, reason: REASON });

    expect(validateSync(dto, PIPE_OPTIONS)).toEqual([]);
    expect(() => toChangeSettingsInput(dto)).toThrow(expect.objectContaining({ code: 'VALIDATION_FAILED' }));
  });
});
