import { describe, expect, it } from '@jest/globals';
import { plainToInstance } from 'class-transformer';
import { validateSync, type ValidationError } from 'class-validator';
import { CreateTeamDto, toCreateTeamInput } from '../../../../src/modules/teams/dto/create-team.dto';
import { ListTeamsQueryDto } from '../../../../src/modules/teams/dto/list-teams-query.dto';
import { toTeamResponse } from '../../../../src/modules/teams/dto/team-response.dto';
import { toUpdateTeamInput, UpdateTeamDto } from '../../../../src/modules/teams/dto/update-team.dto';

/** Flattens nested errors into `path → constraints`, like the global exception factory. */
function flatten(errors: readonly ValidationError[], parent = ''): Record<string, string[]> {
  return Object.fromEntries(
    errors.flatMap((error) => {
      const path = parent === '' ? error.property : `${parent}.${error.property}`;
      const own: [string, string[]][] = error.constraints ? [[path, Object.keys(error.constraints)]] : [];
      return [...own, ...Object.entries(flatten(error.children ?? [], path))];
    }),
  );
}

/** The failed constraints of `plain` as an instance of `type`, by field path. */
function constraintsOf(type: new () => object, plain: object): Record<string, string[]> {
  return flatten(validateSync(plainToInstance(type, plain), { whitelist: true, forbidNonWhitelisted: true }));
}

const VALID = { name: 'Fake Lions', slug: 'fake-lions', colors: { primary: '#aabbcc' } };

describe('CreateTeamDto', () => {
  it('trims the strings and lowercases the colors', () => {
    const dto = plainToInstance(CreateTeamDto, {
      name: ' Fake Lions ',
      slug: ' fake-lions ',
      colors: { primary: '#AABBCC', secondary: ' #FfEe00 ' },
    });

    expect(validateSync(dto)).toEqual([]);
    expect(toCreateTeamInput(dto)).toStrictEqual({
      name: 'Fake Lions',
      slug: 'fake-lions',
      colors: { primary: '#aabbcc', secondary: '#ffee00' },
    });
  });

  it('keeps an omitted secondary color absent', () => {
    const dto = plainToInstance(CreateTeamDto, VALID);

    expect(toCreateTeamInput(dto).colors).toStrictEqual({ primary: '#aabbcc' });
  });

  it.each([
    [{ ...VALID, name: '  ' }, { name: ['isNotEmpty'] }],
    [{ ...VALID, name: 'x'.repeat(61) }, { name: ['maxLength'] }],
    [{ ...VALID, slug: 'Fake Lions' }, { slug: ['matches'] }],
    [{ ...VALID, slug: '-fake' }, { slug: ['matches'] }],
    [{ ...VALID, colors: { primary: '#abc' } }, { 'colors.primary': ['matches'] }],
    [{ ...VALID, colors: { primary: 'red' } }, { 'colors.primary': ['matches'] }],
    [{ ...VALID, colors: { primary: '#aabbcc', secondary: '#gggggg' } }, { 'colors.secondary': ['matches'] }],
    [{ ...VALID, colors: { primary: '#aabbcc', secondary: null } }, { 'colors.secondary': ['isString', 'matches'] }],
    [{ ...VALID, colors: {} }, { 'colors.primary': ['isString', 'matches'] }],
    [{ ...VALID, colors: { primary: '#aabbcc', tertiary: '#000000' } }, { 'colors.tertiary': ['whitelistValidation'] }],
    [{ ...VALID, active: false }, { active: ['whitelistValidation'] }],
  ])('rejects %j', (plain, expected) => {
    const result = constraintsOf(CreateTeamDto, plain);

    expect(Object.fromEntries(Object.entries(result).map(([key, value]) => [key, [...value].sort()]))).toEqual(
      expected,
    );
  });

  it.each([[null], ['#aabbcc'], [undefined]])('rejects the colors %p with isObject', (colors) => {
    expect(constraintsOf(CreateTeamDto, { ...VALID, colors }).colors).toContain('isObject');
  });

  it('requires name and slug', () => {
    expect(Object.keys(constraintsOf(CreateTeamDto, { colors: VALID.colors })).sort()).toEqual(['name', 'slug']);
  });
});

describe('UpdateTeamDto', () => {
  it('maps the given fields, colors in lowercase and without the omitted secondary', () => {
    const dto = plainToInstance(UpdateTeamDto, { slug: 'fake-new', colors: { primary: '#ABCDEF' }, active: false });

    expect(validateSync(dto)).toEqual([]);
    expect(toUpdateTeamInput(dto)).toStrictEqual({
      slug: 'fake-new',
      colors: { primary: '#abcdef' },
      active: false,
    });
  });

  it('validates colors like the create body', () => {
    expect(constraintsOf(UpdateTeamDto, { colors: { primary: '#12345' } })).toEqual({
      'colors.primary': ['matches'],
    });
  });

  it.each([['name'], ['slug'], ['colors'], ['active']])('rejects a null %s', (field) => {
    expect(Object.keys(constraintsOf(UpdateTeamDto, { [field]: null }))).toEqual([field]);
  });

  it('rejects empty colors', () => {
    expect(Object.keys(constraintsOf(UpdateTeamDto, { colors: {} }))).toEqual(['colors.primary']);
  });

  it('rejects a body without fields with atLeastOneField on every field', () => {
    expect(() => toUpdateTeamInput(plainToInstance(UpdateTeamDto, {}))).toThrow(
      expect.objectContaining({
        code: 'VALIDATION_FAILED',
        details: {
          fields: ['name', 'slug', 'colors', 'active'].map((field) => ({
            field,
            constraints: ['atLeastOneField'],
          })),
        },
      }),
    );
  });
});

describe('ListTeamsQueryDto', () => {
  it.each([
    ['true', true],
    ['false', false],
  ])('turns active=%s into %p', (raw, expected) => {
    const dto = plainToInstance(ListTeamsQueryDto, { active: raw });

    expect(validateSync(dto)).toEqual([]);
    expect(dto.active).toBe(expected);
  });

  it('rejects active=yes', () => {
    expect(constraintsOf(ListTeamsQueryDto, { active: 'yes' })).toEqual({ active: ['isBoolean'] });
  });
});

describe('toTeamResponse', () => {
  it('omits an absent secondary color and serializes the dates', () => {
    const at = new Date('2026-01-15T10:00:00.000Z');

    const response = toTeamResponse({
      id: 'fake-id',
      leagueId: 'fake-league',
      name: 'Fake',
      slug: 'fake',
      colors: { primary: '#000000' },
      active: true,
      createdAt: at,
      updatedAt: at,
    });

    expect(response).toStrictEqual({
      id: 'fake-id',
      leagueId: 'fake-league',
      name: 'Fake',
      slug: 'fake',
      colors: { primary: '#000000' },
      active: true,
      createdAt: '2026-01-15T10:00:00.000Z',
      updatedAt: '2026-01-15T10:00:00.000Z',
    });
  });
});
