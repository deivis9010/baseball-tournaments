import { describe, expectTypeOf, it } from 'vitest';
import type { CreateExampleRequest, ExampleResponse, UpdateExampleRequest } from '../../../src/core/index.js';

describe('example contracts', () => {
  it('types the response with its organization, optional description and ISO string dates', () => {
    expectTypeOf<ExampleResponse>().toEqualTypeOf<{
      readonly id: string;
      readonly organizationId: string;
      readonly name: string;
      readonly description?: string;
      readonly createdAt: string;
      readonly updatedAt: string;
    }>();
    expectTypeOf<ExampleResponse['createdAt']>().not.toEqualTypeOf<Date>();
  });

  it('requires a name and makes the description optional on create', () => {
    expectTypeOf<CreateExampleRequest>().toEqualTypeOf<{
      readonly name: string;
      readonly description?: string;
    }>();
  });

  it('makes every field optional on update and never accepts null', () => {
    expectTypeOf<UpdateExampleRequest>().toEqualTypeOf<{
      readonly name?: string;
      readonly description?: string;
    }>();
    expectTypeOf<{ description: null }>().not.toExtend<UpdateExampleRequest>();
  });
});
