// class-validator reads decorator metadata; in the app Nest loads this polyfill, here nothing else does.
import 'reflect-metadata';
import { describe, expect, it } from '@jest/globals';
import { plainToInstance } from 'class-transformer';
import { MaxLength, validateSync } from 'class-validator';
import {
  MaxTextLength,
  MinTextLength,
  TEXT_LENGTH_CONSTRAINTS,
} from '../../../../src/common/validation/text-length.decorator';

class FakeDto {
  @MinTextLength(2)
  @MaxTextLength(4)
  readonly fakeField!: unknown;
}

class FakeListDto {
  @MaxTextLength(2, { each: true })
  readonly fakeItems!: unknown;
}

/** class-validator's own decorator, only to show where it disagrees with `textLength`. */
class ClassValidatorDto {
  @MaxLength(1)
  readonly fakeField!: unknown;
}

/** Returns the `property.constraint` keys of the failures. */
function failuresOf(type: new () => object, body: Record<string, unknown>): string[] {
  return validateSync(plainToInstance(type, body)).flatMap((error) =>
    Object.keys(error.constraints ?? {}).map((constraint) => `${error.property}.${constraint}`),
  );
}

describe('MinTextLength / MaxTextLength', () => {
  it('report the same keys as class-validator, so the web keeps translating them', () => {
    expect(TEXT_LENGTH_CONSTRAINTS).toEqual({ MIN_LENGTH: 'minLength', MAX_LENGTH: 'maxLength' });
  });

  it.each([
    ['two ASCII letters', 'ab'],
    ['four accented letters', 'éñüá'],
    ['four astral emoji (8 UTF-16 units)', '\u{1F600}'.repeat(4)],
    ['two hearts with variation selectors (4 code points)', '\u2764\uFE0F'.repeat(2)],
  ])('accept %s', (_label, value) => {
    expect(failuresOf(FakeDto, { fakeField: value })).toEqual([]);
  });

  it.each([
    ['one letter', 'a', 'fakeField.minLength'],
    ['one astral emoji', '\u{1F600}', 'fakeField.minLength'],
    ['five astral emoji', '\u{1F600}'.repeat(5), 'fakeField.maxLength'],
    ['a ZWJ family (5 code points)', '\u{1F468}\u200D\u{1F469}\u200D\u{1F467}', 'fakeField.maxLength'],
    ['three hearts with variation selectors (6 code points)', '\u2764\uFE0F'.repeat(3), 'fakeField.maxLength'],
  ])('reject %s with %s', (_label, value, failure) => {
    expect(failuresOf(FakeDto, { fakeField: value })).toEqual([failure]);
  });

  it('count a heart with its variation selector as 2, where class-validator counts 1', () => {
    expect(failuresOf(ClassValidatorDto, { fakeField: '\u2764\uFE0F' })).toEqual([]);
    expect(failuresOf(FakeDto, { fakeField: '\u2764\uFE0F' })).toEqual([]);
    expect(failuresOf(FakeDto, { fakeField: '\u2764\uFE0F'.repeat(3) })).toEqual(['fakeField.maxLength']);
  });

  it.each([
    ['a number', 42],
    ['null', null],
    ['an array', ['ab']],
  ])('reject %s, like class-validator does', (_label, value) => {
    expect(failuresOf(FakeDto, { fakeField: value }).sort()).toEqual(['fakeField.maxLength', 'fakeField.minLength']);
  });

  it('check each item of an array with { each: true }', () => {
    expect(failuresOf(FakeListDto, { fakeItems: ['\u{1F600}\u{1F600}', 'ok'] })).toEqual([]);
    expect(failuresOf(FakeListDto, { fakeItems: ['ok', '\u{1F600}'.repeat(3)] })).toEqual(['fakeItems.maxLength']);
  });
});
