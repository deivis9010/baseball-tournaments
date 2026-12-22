import type { PlayerIdentityResponse } from '@baseball-tournaments/contracts/baseball';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import type { PlayerIdentityView } from '../player-identity.types';

/** OpenAPI description of `PlayerIdentityResponse`. */
export class PlayerIdentityResponseDto implements PlayerIdentityResponse {
  @ApiProperty()
  readonly hasCurp!: boolean;

  @ApiPropertyOptional({ description: 'Only the last four characters visible. Absent without a CURP.' })
  readonly curpMasked?: string;

  @ApiPropertyOptional({ description: 'Privacy notice accepted with this CURP. Absent without a CURP.' })
  readonly noticeVersion?: string;

  @ApiPropertyOptional({ format: 'date-time', description: 'Absent without a CURP.' })
  readonly noticeAcceptedAt?: string;
}

/** Builds the response field by field, so a field added to the view is not exposed by accident. */
export function toPlayerIdentityResponse(view: PlayerIdentityView | null): PlayerIdentityResponse {
  if (view === null) return { hasCurp: false };
  return {
    hasCurp: true,
    curpMasked: view.curpMasked,
    noticeVersion: view.noticeVersion,
    noticeAcceptedAt: view.noticeAcceptedAt.toISOString(),
  };
}
