import { DEFAULT_TOURNAMENT_SETTINGS } from '@baseball-tournaments/contracts/baseball';
import { describe, expect, it } from '@jest/globals';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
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
