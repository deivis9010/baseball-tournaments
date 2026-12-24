import {
  type ChangeRosterEntryStatusRequest,
  ROSTER_DECISIONS,
  ROSTER_REASON_LIMITS,
  ROSTER_STATUS_CHANGES,
  type RosterStatusChange,
} from '@baseball-tournaments/contracts/baseball';
import { ERROR_CODES, type ValidationErrorDetails } from '@baseball-tournaments/contracts/core';
import { HttpStatus } from '@nestjs/common';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsInt, IsNotEmpty, IsString, Min } from 'class-validator';
import { AppError } from '../../../common/errors/app-error';
import { IsOptionalButNotNull } from '../../../common/validation/is-optional-but-not-null.decorator';
import { MaxTextLength } from '../../../common/validation/text-length.decorator';
import { Trim } from '../../../common/validation/trim.decorator';
import { type ChangeRosterEntryStatusInput, FIRST_ROSTER_ENTRY_REVISION } from '../rosters.types';

/** Constraint of `reason` on a rejection without one. */
export const REQUIRED_TO_REJECT = 'requiredToReject';

/** Constraint of `reason` on a release without one. */
export const REQUIRED_TO_RELEASE = 'requiredToRelease';

/**
 * Constraint of a field the status change does not take (`reason` on an approval, the exception on a
 * rejection or a release).
 */
export const NOT_FOR_DECISION = 'notForDecision';

const REASON_DESCRIPTION = 'Trimmed, 1–300 characters. Must not hold personal data (CURP, phones, addresses).';

/**
 * Body of `PATCH .../roster-entries/:id/status`: the board's decision (approve, reject) or a release
 * (board or the team's manager). The types and lengths are checked here; which field goes with which
 * status is checked by `toChangeRosterEntryStatusInput`, and who may do it and the roster rules by the
 * service.
 */
export class ChangeRosterEntryStatusDto {
  @ApiProperty({ enum: Object.values(ROSTER_STATUS_CHANGES) })
  @IsIn(Object.values(ROSTER_STATUS_CHANGES))
  readonly status!: RosterStatusChange;

  @ApiProperty({
    type: 'integer',
    minimum: FIRST_ROSTER_ENTRY_REVISION,
    description: 'The `revision` of the entry as it was read; an older one answers 409.',
  })
  @IsInt()
  @Min(FIRST_ROSTER_ENTRY_REVISION)
  readonly revision!: number;

  @ApiPropertyOptional({
    maxLength: ROSTER_REASON_LIMITS.maxLength,
    description: `Why it is rejected or released, shown to the team. Required for both. ${REASON_DESCRIPTION}`,
  })
  @IsOptionalButNotNull()
  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxTextLength(ROSTER_REASON_LIMITS.maxLength)
  readonly reason?: string;

  @ApiPropertyOptional({
    maxLength: ROSTER_REASON_LIMITS.maxLength,
    description: `Why a player without a CURP is approved (an exception; board only). ${REASON_DESCRIPTION}`,
  })
  @IsOptionalButNotNull()
  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxTextLength(ROSTER_REASON_LIMITS.maxLength)
  readonly curpExceptionReason?: string;
}

/**
 * The service input of a validated body. A rejection without `reason` → 400 `requiredToReject`, a release
 * without one → 400 `requiredToRelease`; `reason` on an approval, or `curpExceptionReason` on a rejection
 * or a release → 400 `notForDecision`.
 */
export function toChangeRosterEntryStatusInput(dto: ChangeRosterEntryStatusDto): ChangeRosterEntryStatusInput {
  if (dto.status === ROSTER_DECISIONS.APPROVED) {
    if (dto.reason !== undefined) throw invalidField('reason', NOT_FOR_DECISION);
    return {
      status: dto.status,
      revision: dto.revision,
      ...(dto.curpExceptionReason === undefined ? {} : { curpExceptionReason: dto.curpExceptionReason }),
    };
  }
  if (dto.curpExceptionReason !== undefined) throw invalidField('curpExceptionReason', NOT_FOR_DECISION);
  if (dto.status === ROSTER_DECISIONS.REJECTED) {
    if (dto.reason === undefined) throw invalidField('reason', REQUIRED_TO_REJECT);
    return { status: dto.status, revision: dto.revision, reason: dto.reason };
  }
  if (dto.reason === undefined) throw invalidField('reason', REQUIRED_TO_RELEASE);
  return { status: dto.status, revision: dto.revision, reason: dto.reason };
}

function invalidField(field: keyof ChangeRosterEntryStatusRequest, constraint: string): AppError {
  const details: ValidationErrorDetails = { fields: [{ field, constraints: [constraint] }] };
  return new AppError(ERROR_CODES.VALIDATION_FAILED, HttpStatus.BAD_REQUEST, details);
}
