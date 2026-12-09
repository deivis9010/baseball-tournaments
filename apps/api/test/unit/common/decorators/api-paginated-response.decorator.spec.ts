import { afterAll, beforeAll, describe, expect, it } from '@jest/globals';
import { Controller, Get, type INestApplication, type NestApplicationOptions } from '@nestjs/common';
import { ApiProperty, DocumentBuilder, type OpenAPIObject, SwaggerModule } from '@nestjs/swagger';
import { Test } from '@nestjs/testing';
import { ApiPaginatedResponse } from '../../../../src/common/decorators/api-paginated-response.decorator';

class FakeItemDto {
  @ApiProperty()
  readonly fakeName!: string;
}

@Controller('fake-items')
class FakeListController {
  @Get()
  @ApiPaginatedResponse(FakeItemDto)
  list(): never {
    throw new Error('not called');
  }
}

describe('ApiPaginatedResponse', () => {
  let app: INestApplication;
  let document: OpenAPIObject;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ controllers: [FakeListController] }).compile();
    const appOptions: Pick<NestApplicationOptions, 'logger'> = { logger: false };
    app = moduleRef.createNestApplication(appOptions);
    document = SwaggerModule.createDocument(app, new DocumentBuilder().build());
  });

  afterAll(async () => {
    await app.close();
  });

  it('documents the 200 as items of the given model plus total, page and limit', () => {
    const response = document.paths['/fake-items']?.get?.responses['200'];

    expect(response).toMatchObject({
      content: {
        'application/json': {
          schema: {
            required: ['items', 'total', 'page', 'limit'],
            properties: {
              items: { type: 'array', items: { $ref: '#/components/schemas/FakeItemDto' } },
              total: { type: 'integer' },
              page: { type: 'integer', maximum: 1000 },
              limit: { type: 'integer', maximum: 100 },
            },
          },
        },
      },
    });
  });

  it('registers the item model in the components', () => {
    expect(document.components?.schemas).toHaveProperty('FakeItemDto');
  });
});
