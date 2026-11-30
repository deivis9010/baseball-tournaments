// class-validator reads decorator metadata; in the app Nest loads this polyfill, here nothing else does.
import 'reflect-metadata';
import { describe, expect, it } from '@jest/globals';
import { plainToInstance } from 'class-transformer';
import { IsString, validateSync } from 'class-validator';
import { IsOptionalButNotNull } from '../../../../src/common/validation/is-optional-but-not-null.decorator';

class FakeDto {
  @IsOptionalButNotNull()
  @IsString()
  readonly fakeField?: string;
}

/** `property.constraint` keys that fail for `body`. */
function failuresOf(body: Record<string, unknown>): string[] {
  return validateSync(plainToInstance(FakeDto, body)).flatMap((error) =>
    Object.keys(error.constraints ?? {}).map((constraint) => `${error.property}.${constraint}`),
  );
}

describe('IsOptionalButNotNull', () => {
  it('skips the other validators when the property is missing', () => {
    expect(failuresOf({})).toEqual([]);
  });

  it('skips the other validators when the property is undefined', () => {
    expect(failuresOf({ fakeField: undefined })).toEqual([]);
  });

  it('runs the other validators on a present value', () => {
    expect(failuresOf({ fakeField: 'fake' })).toEqual([]);
    expect(failuresOf({ fakeField: 1 })).toEqual(['fakeField.isString']);
  });

  it('runs the other validators on null, so null is rejected', () => {
    expect(failuresOf({ fakeField: null })).toEqual(['fakeField.isString']);
  });
});
