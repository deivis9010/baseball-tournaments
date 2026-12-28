import type { TeamManagerCandidateResponse } from '@baseball-tournaments/contracts/baseball';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsEmail, IsString } from 'class-validator';
import { MaxTextLength } from '../../../common/validation/text-length.decorator';
import { Trim } from '../../../common/validation/trim.decorator';
import type { ActiveAccountRecord } from '../../../core/organizations/organizations.types';
import { USER_EMAIL_MAX_LENGTH } from '../../../core/users/schemas/user.schema';

/**
 * Body of `POST /api/organizations/:organizationId/teams/:teamId/managers/candidate` (board): the email to
 * check. A POST, not a GET, so the email stays out of the query string and the access logs, like the
 * assignment body.
 */
export class TeamManagerCandidateDto {
  @ApiProperty({ maxLength: USER_EMAIL_MAX_LENGTH, example: 'manager@example.test' })
  @Trim()
  @IsString()
  @MaxTextLength(USER_EMAIL_MAX_LENGTH)
  @IsEmail()
  readonly email!: string;
}

/** OpenAPI description of `TeamManagerCandidateResponse`: the active account found by its email. */
export class TeamManagerCandidateResponseDto implements TeamManagerCandidateResponse {
  @ApiProperty({ example: '665f1c2e8a1b2c3d4e5f6a7b' })
  readonly userId!: string;

  @ApiProperty({ example: 'manager@example.test' })
  readonly email!: string;

  @ApiPropertyOptional({ example: 'Fake Manager', description: 'Absent when the account has none.' })
  readonly displayName?: string;
}

/** Builds the response field by field, so a field added to the record is not exposed by accident. */
export function toTeamManagerCandidateResponse(account: ActiveAccountRecord): TeamManagerCandidateResponse {
  return {
    userId: account.id,
    email: account.email,
    ...(account.displayName === undefined ? {} : { displayName: account.displayName }),
  };
}
