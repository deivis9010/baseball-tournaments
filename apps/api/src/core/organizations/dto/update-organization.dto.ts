import type { UpdateOrganizationRequest } from '@baseball-tournaments/contracts/core';
import { PartialType } from '@nestjs/swagger';
import { assertAtLeastOneField } from '../../../common/validation/at-least-one-field';
import type { UpdateOrganizationInput } from '../organizations.types';
import { CreateOrganizationDto } from './create-organization.dto';

/**
 * Body of `PATCH /api/organizations/:organizationId` (super admin only): the fields of
 * `CreateOrganizationDto`, all optional, with the same validators, trim and OpenAPI metadata. A
 * missing field keeps its value; `null` is rejected (`skipNullProperties: false` makes the fields
 * optional with `ValidateIf(value !== undefined)` instead of `@IsOptional()`). Any other field, such
 * as `status`, is rejected by the global ValidationPipe (`forbidNonWhitelisted`). A body without any
 * field is rejected by `toUpdateOrganizationInput`.
 */
export class UpdateOrganizationDto
  extends PartialType(CreateOrganizationDto, { skipNullProperties: false })
  implements UpdateOrganizationRequest {}

/** Every field a PATCH may change; `toUpdateOrganizationInput` requires at least one of them. */
const UPDATABLE_FIELDS = ['name', 'slug'] as const satisfies readonly (keyof UpdateOrganizationDto)[];

/**
 * The service input of a validated body. It copies only the defined fields: DTO class fields exist on
 * the instance even when the body omits them, and a `$set` with `undefined` must not touch the
 * document. A body with no field → 400 VALIDATION_FAILED (`atLeastOneField` on `name` and `slug`).
 */
export function toUpdateOrganizationInput(dto: UpdateOrganizationDto): UpdateOrganizationInput {
  assertAtLeastOneField(dto, UPDATABLE_FIELDS);
  return {
    ...(dto.name === undefined ? {} : { name: dto.name }),
    ...(dto.slug === undefined ? {} : { slug: dto.slug }),
  };
}
