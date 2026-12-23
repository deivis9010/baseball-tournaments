import type { RevealPlayerIdentityResponse } from '@baseball-tournaments/contracts/baseball';
import { ApiProperty } from '@nestjs/swagger';

/** OpenAPI description of `RevealPlayerIdentityResponse`. */
export class RevealPlayerIdentityResponseDto implements RevealPlayerIdentityResponse {
  @ApiProperty({ description: 'The full CURP, normalized. Every reveal is audited.' })
  readonly curp!: string;
}
