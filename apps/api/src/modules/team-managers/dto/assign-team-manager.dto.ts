import type { AssignTeamManagerRequest } from '@baseball-tournaments/contracts/baseball';
import { ApiProperty } from '@nestjs/swagger';
import { IsEmail, IsString } from 'class-validator';
import { MaxTextLength } from '../../../common/validation/text-length.decorator';
import { Trim } from '../../../common/validation/trim.decorator';
import { USER_EMAIL_MAX_LENGTH } from '../../../core/users/schemas/user.schema';
import type { AssignTeamManagerInput } from '../team-managers.types';

/**
 * Body of `POST /api/organizations/:organizationId/teams/:teamId/managers` (board): the email of the
 * account to make manager of the team. Trimmed here; the core lowercases it like every stored email and
 * looks it up exactly. The email travels in the body, never in the path, so it does not reach the logs.
 */
export class AssignTeamManagerDto implements AssignTeamManagerRequest {
  @ApiProperty({ maxLength: USER_EMAIL_MAX_LENGTH, example: 'manager@example.test' })
  @Trim()
  @IsString()
  @MaxTextLength(USER_EMAIL_MAX_LENGTH)
  @IsEmail()
  readonly email!: string;
}

/** The service input of a validated body. */
export function toAssignTeamManagerInput(dto: AssignTeamManagerDto): AssignTeamManagerInput {
  return { email: dto.email };
}
