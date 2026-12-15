import type { UpdateTournamentRequest } from '@baseball-tournaments/contracts/baseball';
import { OmitType, PartialType } from '@nestjs/swagger';
import { assertAtLeastOneField } from '../../../common/validation/at-least-one-field';
import type { UpdateTournamentInput } from '../tournaments.types';
import { CreateTournamentDto } from './create-tournament.dto';

/**
 * Body of `PATCH /api/organizations/:organizationId/tournaments/:id`: the fields of
 * `CreateTournamentDto` except `seasonId`, all optional with the same validators. The season never
 * changes and status and settings have their own endpoints, so `seasonId`, `status`, `settings` or
 * `changeHistory` here → 400 (whitelist). `null` is rejected. A body without any field is rejected by
 * `toUpdateTournamentInput`.
 */
export class UpdateTournamentDto
  extends PartialType(OmitType(CreateTournamentDto, ['seasonId'] as const), { skipNullProperties: false })
  implements UpdateTournamentRequest {}

/** Every field a PATCH may change; `toUpdateTournamentInput` requires at least one of them. */
const UPDATABLE_FIELDS = [
  'name',
  'slug',
  'categoryId',
  'startsOn',
  'endsOn',
] as const satisfies readonly (keyof UpdateTournamentDto)[];

/**
 * The service input of a validated body: only the defined fields, `categoryId` in lowercase. A body
 * with no field → 400 VALIDATION_FAILED (`atLeastOneField`).
 */
export function toUpdateTournamentInput(dto: UpdateTournamentDto): UpdateTournamentInput {
  assertAtLeastOneField(dto, UPDATABLE_FIELDS);
  return {
    ...(dto.name === undefined ? {} : { name: dto.name }),
    ...(dto.slug === undefined ? {} : { slug: dto.slug }),
    ...(dto.categoryId === undefined ? {} : { categoryId: dto.categoryId.toLowerCase() }),
    ...(dto.startsOn === undefined ? {} : { startsOn: dto.startsOn }),
    ...(dto.endsOn === undefined ? {} : { endsOn: dto.endsOn }),
  };
}
