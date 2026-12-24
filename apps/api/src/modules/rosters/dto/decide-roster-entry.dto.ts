import {
  type DecideRosterEntryRequest,
  ROSTER_DECISIONS,
  ROSTER_REASON_LIMITS,
  type RosterDecision,
} from '@baseball-tournaments/contracts/baseball';
import { ERROR_CODES, type ValidationErrorDetails } from '@baseball-tournaments/contracts/core';
import { HttpStatus } from '@nestjs/common';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsInt, IsNotEmpty, IsString, Min } from 'class-validator';
import { AppError } from '../../../common/errors/app-error';
import { IsOptionalButNotNull } from '../../../common/validation/is-optional-but-not-null.decorator';
import { MaxTextLength } from '../../../common/validation/text-length.decorator';
import { Trim } from '../../../common/validation/trim.decorator';
import { type DecideRosterEntryInput, FIRST_ROSTER_ENTRY_REVISION } from '../rosters.types';

/** Constraint of `reason` on a rejection without one. */
export const REQUIRED_TO_REJECT = 'requiredToReject';

/** Constraint of a field the decision does not take (`reason` on an approval, the exception on a rejection). */
export const NOT_FOR_DECISION = 'notForDecision';

const REASON_DESCRIPTION = 'Trimmed, 1–300 characters. Must not hold personal data (CURP, phones, addresses).';

/**
 * Body of `PATCH .../roster-entries/:id/status` (board). The types and lengths are checked here; which
 * field goes with which decision is checked by `toDecideRosterEntryInput`, and the roster rules by the
 * service.
 */
export class DecideRosterEntryDto {
  @ApiProperty({ enum: Object.values(ROSTER_DECISIONS) })
  @IsIn(Object.values(ROSTER_DECISIONS))
  readonly status!: RosterDecision;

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
    description: `Why it is rejected, shown to the team. Required to reject. ${REASON_DESCRIPTION}`,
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
 * The service input of a validated body. A rejection without `reason` → 400 `requiredToReject`; `reason`
 * on an approval or `curpExceptionReason` on a rejection → 400 `notForDecision`.
 */
export function toDecideRosterEntryInput(dto: DecideRosterEntryDto): DecideRosterEntryInput {
  if (dto.status === ROSTER_DECISIONS.APPROVED) {
    if (dto.reason !== undefined) throw invalidField('reason', NOT_FOR_DECISION);
    return {
      status: dto.status,
      revision: dto.revision,
      ...(dto.curpExceptionReason === undefined ? {} : { curpExceptionReason: dto.curpExceptionReason }),
    };
  }
  if (dto.curpExceptionReason !== undefined) throw invalidField('curpExceptionReason', NOT_FOR_DECISION);
  if (dto.reason === undefined) throw invalidField('reason', REQUIRED_TO_REJECT);
  return { status: dto.status, revision: dto.revision, reason: dto.reason };
}

function invalidField(field: keyof DecideRosterEntryRequest, constraint: string): AppError {
  const details: ValidationErrorDetails = { fields: [{ field, constraints: [constraint] }] };
  return new AppError(ERROR_CODES.VALIDATION_FAILED, HttpStatus.BAD_REQUEST, details);
}
