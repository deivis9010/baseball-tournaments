import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { type HydratedDocument, SchemaTypes, type Types } from 'mongoose';
import { textLengthValidators } from '../../../common/database/text-length-validators';

export const EXAMPLE_COLLECTION = 'examples';
export const EXAMPLE_NAME_MAX_LENGTH = 80;
export const EXAMPLE_DESCRIPTION_MAX_LENGTH = 500;

/**
 * Reference resource of the layered module pattern (H2). Every example belongs to one organization
 * (`organizationId`), and every query filters by it. `name` is unique inside its organization: the
 * index `{ organizationId, name }` is the rule, the repository reports a violation as
 * `DuplicateKeyError`. `createdAt`/`updatedAt` are set by
 * `timestamps`; `versionKey` is off, so no `__v` is stored.
 *
 * The `!` on the properties only tells TypeScript that Mongoose fills them; the class is never
 * instantiated by our code (it only describes the schema).
 */
@Schema({ collection: EXAMPLE_COLLECTION, timestamps: true, versionKey: false })
export class Example {
  @Prop({ type: SchemaTypes.ObjectId, required: true })
  organizationId!: Types.ObjectId;

  @Prop({
    type: String,
    required: true,
    trim: true,
    validate: textLengthValidators({ min: 1, max: EXAMPLE_NAME_MAX_LENGTH }),
  })
  name!: string;

  /** Absent when there is none; `textLengthValidators({ min: 1 })` keeps an empty string out of the database. */
  @Prop({ type: String, validate: textLengthValidators({ min: 1, max: EXAMPLE_DESCRIPTION_MAX_LENGTH }) })
  description?: string;
}

export type ExampleDocument = HydratedDocument<Example>;

/** An `examples` document as stored (what `lean()` and `toObject()` return). */
export interface ExampleStored extends Example {
  readonly _id: Types.ObjectId;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export const ExampleSchema = SchemaFactory.createForClass(Example);

/** One name per organization; two organizations may use the same name. */
ExampleSchema.index({ organizationId: 1, name: 1 }, { unique: true });
/** Supports `findPage` of one organization in its default order (newest first, `_id` breaks ties). */
ExampleSchema.index({ organizationId: 1, createdAt: -1, _id: -1 });
