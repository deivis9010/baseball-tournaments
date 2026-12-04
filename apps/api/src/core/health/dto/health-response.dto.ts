import type { HealthResponse } from '@baseball-tournaments/contracts/core';
import { ApiProperty } from '@nestjs/swagger';

/** OpenAPI description of `HealthResponse['checks']`. */
export class HealthChecksDto implements Readonly<HealthResponse['checks']> {
  @ApiProperty({ enum: ['up'], description: 'MongoDB answered a ping.' })
  readonly mongo!: 'up';
}

/**
 * OpenAPI description of `HealthResponse` from the contracts package (the service returns plain
 * objects of that shape). It never carries a version, host, URI or error message: the endpoint is
 * public and those would help an attacker map the deployment.
 */
export class HealthResponseDto implements HealthResponse {
  @ApiProperty({ enum: ['ok'] })
  readonly status!: 'ok';

  @ApiProperty({ type: HealthChecksDto })
  readonly checks!: HealthChecksDto;
}
