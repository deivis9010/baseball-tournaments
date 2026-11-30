import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import type { HydratedDocument, Types } from 'mongoose';

export const EXAMPLE_COLLECTION = 'examples';
export const EXAMPLE_NAME_MAX_LENGTH = 80;
export const EXAMPLE_DESCRIPTION_MAX_LENGTH = 500;

/**
 * Reference resource of the layered module pattern (H2). `name` is unique: the index is the rule,
 * the repository reports a violation as `DuplicateKeyError`. `createdAt`/`updatedAt` are set by
 * `timestamps`; `versionKey` is off, so no `__v` is stored.
 *
 * The `!` on the properties only tells TypeScript that Mongoose fills them; the class is never
 * instantiated by our code (it only describes the schema).
 */
@Schema({ collection: EXAMPLE_COLLECTION, timestamps: true, versionKey: false })
export class Example {
  @Prop({ type: String, required: true, unique: true, trim: true, minlength: 1, maxlength: EXAMPLE_NAME_MAX_LENGTH })
  name!: string;

  /** Absent when there is none; `minlength: 1` keeps an empty string out of the database. */
  @Prop({ type: String, minlength: 1, maxlength: EXAMPLE_DESCRIPTION_MAX_LENGTH })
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

/** Supports the default order of `findPage` (newest first, `_id` breaks ties). */
ExampleSchema.index({ createdAt: -1, _id: -1 });
