import { ApiProperty } from '@nestjs/swagger';

/**
 * Body of a healthy `GET /api/health`. It never carries a version, host, URI or error message:
 * the endpoint is public and those would help an attacker map the deployment.
 */
export interface HealthResponse {
  readonly status: 'ok';
  /** State of each dependency the API needs to serve requests. */
  readonly checks: { readonly mongo: 'up' };
}

/** OpenAPI description of `HealthResponse['checks']`. */
export class HealthChecksDto implements Readonly<HealthResponse['checks']> {
  @ApiProperty({ enum: ['up'], description: 'MongoDB answered a ping.' })
  readonly mongo!: 'up';
}

/** OpenAPI description of `HealthResponse` (the service returns plain objects of that shape). */
export class HealthResponseDto implements HealthResponse {
  @ApiProperty({ enum: ['ok'] })
  readonly status!: 'ok';

  @ApiProperty({ type: HealthChecksDto })
  readonly checks!: HealthChecksDto;
}
