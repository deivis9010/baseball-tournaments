// class-validator reads decorator metadata; in the app Nest loads this polyfill, here nothing else does.
import 'reflect-metadata';
import { describe, expect, it } from '@jest/globals';
import { plainToInstance } from 'class-transformer';
import { IsNotEmpty, IsString, validateSync } from 'class-validator';
import { Trim } from '../../../../src/common/validation/trim.decorator';

class FakeDto {
  @Trim()
  @IsString()
  @IsNotEmpty()
  readonly fakeField!: unknown;
}

/** What the global ValidationPipe does: transform, then validate. Returns `property.constraint` keys. */
function failuresOf(body: Record<string, unknown>): string[] {
  return validateSync(plainToInstance(FakeDto, body)).flatMap((error) =>
    Object.keys(error.constraints ?? {}).map((constraint) => `${error.property}.${constraint}`),
  );
}

describe('Trim', () => {
  it('removes leading and trailing whitespace from a string', () => {
    const dto = plainToInstance(FakeDto, { fakeField: ' \t fake value \n ' });

    expect(dto.fakeField).toBe('fake value');
  });

  it('trims before the validators run, so only spaces fail isNotEmpty', () => {
    expect(failuresOf({ fakeField: '   ' })).toEqual(['fakeField.isNotEmpty']);
  });

  it.each([
    ['a number', 42],
    ['null', null],
    ['an object', { $gt: ' ' }],
  ])('leaves %s untouched, so isString still rejects it', (_case, value) => {
    const dto = plainToInstance(FakeDto, { fakeField: value });

    expect(dto.fakeField).toEqual(value);
    expect(failuresOf({ fakeField: value })).toContain('fakeField.isString');
  });
});
