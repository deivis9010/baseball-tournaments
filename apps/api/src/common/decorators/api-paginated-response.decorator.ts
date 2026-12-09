import { MAX_PAGE, MAX_PAGE_LIMIT } from '@baseball-tournaments/contracts/core';
import { applyDecorators, type Type } from '@nestjs/common';
import { ApiExtraModels, ApiOkResponse, getSchemaPath } from '@nestjs/swagger';

/**
 * OpenAPI `200` of a paginated list: `PaginatedResponse<item>` (`{ items, total, page, limit }`).
 * Swagger cannot read generics, so the schema is written here once and `item` is referenced by
 * `$ref` (registered with `ApiExtraModels`). Use it on every list handler:
 * `@ApiPaginatedResponse(TeamResponseDto)`.
 */
export function ApiPaginatedResponse(item: Type<unknown>): MethodDecorator & ClassDecorator {
  return applyDecorators(
    ApiExtraModels(item),
    ApiOkResponse({
      schema: {
        type: 'object',
        required: ['items', 'total', 'page', 'limit'],
        properties: {
          items: { type: 'array', items: { $ref: getSchemaPath(item) } },
          total: { type: 'integer', minimum: 0 },
          page: { type: 'integer', minimum: 1, maximum: MAX_PAGE },
          limit: { type: 'integer', minimum: 1, maximum: MAX_PAGE_LIMIT },
        },
      },
    }),
  );
}
