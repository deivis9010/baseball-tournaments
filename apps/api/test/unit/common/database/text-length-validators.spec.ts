import { describe, expect, it } from '@jest/globals';
import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Mongoose } from 'mongoose';
import { toMongooseValidationDetails } from '../../../../src/common/database/mongoose-validation-details';
import { textLengthValidators } from '../../../../src/common/database/text-length-validators';

/** A separate Mongoose instance, so the throwaway model is not registered on the global one. */
const fakeMongoose = new Mongoose();

/** Throwaway schema declared the way the real ones are (`@Prop` with `validate`). */
@Schema()
class FakeTextDocument {
  @Prop({ type: String, trim: true, validate: textLengthValidators({ min: 2, max: 4 }) })
  fakeName?: string;

  @Prop({ type: String, validate: textLengthValidators({ max: 2 }) })
  fakeNote?: string;

  @Prop({ type: [{ type: String, validate: textLengthValidators({ min: 1, max: 2 }) }], default: undefined })
  fakeItems?: string[];
}

const FakeModel = fakeMongoose.model(FakeTextDocument.name, SchemaFactory.createForClass(FakeTextDocument));

/** The `details` of the 400 the API would answer, or `undefined` when the document is valid. */
async function detailsOf(values: Record<string, unknown>): Promise<ReturnType<typeof toMongooseValidationDetails>> {
  return new FakeModel(values).validate().then(
    () => undefined,
    (error: unknown) => toMongooseValidationDetails(error),
  );
}

describe('textLengthValidators', () => {
  it('returns no validator without limits, one per given limit', () => {
    expect(textLengthValidators({})).toEqual([]);
    expect(textLengthValidators({ max: 3 }).map((validator) => validator.type)).toEqual(['maxLength']);
    expect(textLengthValidators({ min: 1, max: 3 }).map((validator) => validator.type)).toEqual([
      'minLength',
      'maxLength',
    ]);
  });

  it('never quotes the value in its messages', () => {
    for (const validator of textLengthValidators({ min: 1, max: 3 })) {
      expect(validator.message).not.toContain('{VALUE}');
    }
  });

  it.each([
    ['two ASCII letters', 'ab'],
    ['four astral emoji (8 UTF-16 units)', '\u{1F600}'.repeat(4)],
    ['two hearts with variation selectors (4 code points)', '\u2764\uFE0F'.repeat(2)],
  ])('accepts %s', async (_label, value) => {
    expect(await detailsOf({ fakeName: value })).toBeUndefined();
  });

  it.each([
    ['one astral emoji', '\u{1F600}', 'minLength'],
    ['only spaces (empty once trimmed)', '   ', 'minLength'],
    ['five astral emoji', '\u{1F600}'.repeat(5), 'maxLength'],
    ['a ZWJ family (5 code points)', '\u{1F468}\u200D\u{1F469}\u200D\u{1F467}', 'maxLength'],
  ])('rejects %s with the %s constraint, the DTO key', async (_label, value, constraint) => {
    expect(await detailsOf({ fakeName: value })).toEqual({
      fields: [{ field: 'fakeName', constraints: [constraint] }],
    });
  });

  it('skips a missing value and null: the type and required cover them', async () => {
    expect(await detailsOf({})).toBeUndefined();
    expect(await detailsOf({ fakeName: null, fakeNote: null })).toBeUndefined();
  });

  it('validates each item of an array of strings', async () => {
    expect(await detailsOf({ fakeItems: ['\u{1F600}\u{1F600}', 'a'] })).toBeUndefined();
    expect(await detailsOf({ fakeItems: ['ok', '\u{1F600}'.repeat(3)] })).toEqual({
      fields: [{ field: 'fakeItems.1', constraints: ['maxLength'] }],
    });
    expect(await detailsOf({ fakeItems: [''] })).toEqual({
      fields: [{ field: 'fakeItems.0', constraints: ['minLength'] }],
    });
  });

  it('works with a single limit', async () => {
    expect(await detailsOf({ fakeNote: '\u{1F600}'.repeat(3) })).toEqual({
      fields: [{ field: 'fakeNote', constraints: ['maxLength'] }],
    });
  });
});
