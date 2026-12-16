import { describe, expect, it } from '@jest/globals';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { CreateCategoryDto, toCreateCategoryInput } from '../../../../src/modules/categories/dto/create-category.dto';
import { ListCategoriesQueryDto } from '../../../../src/modules/categories/dto/list-categories-query.dto';
import { toUpdateCategoryInput, UpdateCategoryDto } from '../../../../src/modules/categories/dto/update-category.dto';

/** The failed constraints of `plain` as an instance of `type`, by field. */
function constraintsOf(type: new () => object, plain: object): Record<string, string[]> {
  const errors = validateSync(plainToInstance(type, plain));
  return Object.fromEntries(errors.map((error) => [error.property, Object.keys(error.constraints ?? {})]));
}

describe('CreateCategoryDto', () => {
  it('accepts a body with only a name, and an empty slug or description as "none"', () => {
    const dto = plainToInstance(CreateCategoryDto, { name: ' Fake Wood ', slug: '  ', description: '' });

    expect(validateSync(dto)).toEqual([]);
    expect(toCreateCategoryInput(dto)).toEqual({ name: 'Fake Wood' });
  });

  it.each(['Fake-Upper', 'fake--double', '-fake', 'x'])('rejects the slug %p with matches', (slug) => {
    expect(constraintsOf(CreateCategoryDto, { name: 'Fake', slug })).toEqual({ slug: ['matches'] });
  });

  it('rejects a null slug', () => {
    expect(constraintsOf(CreateCategoryDto, { name: 'Fake', slug: null }).slug).toContain('isString');
  });

  it('rejects a name over 60 characters and a description over 300', () => {
    expect(constraintsOf(CreateCategoryDto, { name: 'x'.repeat(61), description: 'x'.repeat(301) })).toEqual({
      name: ['maxLength'],
      description: ['maxLength'],
    });
  });
});

describe('UpdateCategoryDto', () => {
  it('maps empty optional strings to null and keeps active', () => {
    const dto = plainToInstance(UpdateCategoryDto, { slug: '', description: ' ', active: false });

    expect(validateSync(dto)).toEqual([]);
    expect(toUpdateCategoryInput(dto)).toEqual({ slug: null, description: null, active: false });
  });

  it('rejects a non-boolean or null active', () => {
    expect(constraintsOf(UpdateCategoryDto, { active: 'false' })).toEqual({ active: ['isBoolean'] });
    expect(constraintsOf(UpdateCategoryDto, { active: null })).toEqual({ active: ['isBoolean'] });
  });

  it('rejects a body without fields with atLeastOneField on every field', () => {
    expect(() => toUpdateCategoryInput(plainToInstance(UpdateCategoryDto, {}))).toThrow(
      expect.objectContaining({
        code: 'VALIDATION_FAILED',
        details: {
          fields: ['name', 'slug', 'description', 'active'].map((field) => ({
            field,
            constraints: ['atLeastOneField'],
          })),
        },
      }),
    );
  });
});

describe('ListCategoriesQueryDto', () => {
  it.each([
    ['true', true],
    ['false', false],
  ])('turns active=%s into %p', (raw, expected) => {
    const dto = plainToInstance(ListCategoriesQueryDto, { active: raw });

    expect(validateSync(dto)).toEqual([]);
    expect(dto.active).toBe(expected);
  });

  it.each([['yes'], [['true', 'false']]])('rejects active=%p', (raw) => {
    expect(constraintsOf(ListCategoriesQueryDto, { active: raw })).toEqual({ active: ['isBoolean'] });
  });

  it('leaves active undefined when the query omits it', () => {
    const dto = plainToInstance(ListCategoriesQueryDto, {});

    expect(validateSync(dto)).toEqual([]);
    expect(dto.active).toBeUndefined();
  });
});
