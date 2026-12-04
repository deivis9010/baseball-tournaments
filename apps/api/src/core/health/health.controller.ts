import type { HealthResponse } from '@baseball-tournaments/contracts/core';
import { Controller, Get, Header } from '@nestjs/common';
import { ApiOkResponse, ApiServiceUnavailableResponse, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Public } from '../../common/decorators/public.decorator';
import { HealthResponseDto } from './dto/health-response.dto';
import { HEALTH_RATE_LIMIT, HEALTH_ROUTE } from './health.constants';
import { HealthService } from './health.service';

/**
 * `GET /api/health` for the hosting platform's probes and uptime monitors.
 *
 * Public (probes have no session). Its own rate limit instead of the global one (`@Throttle`
 * overrides the `default` throttler): probes poll often from a single IP, and a 429 would make the
 * platform restart a healthy app. It is not skipped entirely because the route is public and pings
 * the database, so `HEALTH_RATE_LIMIT` keeps a generous ceiling per client.
 */
@ApiTags('health')
@Controller(HEALTH_ROUTE)
export class HealthController {
  constructor(private readonly healthService: HealthService) {}

  @Get()
  @Public()
  @Throttle({ default: HEALTH_RATE_LIMIT })
  // A cached "ok" would hide an outage.
  @Header('Cache-Control', 'no-store')
  @ApiOkResponse({ type: HealthResponseDto })
  @ApiServiceUnavailableResponse({ description: 'SERVICE_UNAVAILABLE: MongoDB is down or too slow.' })
  check(): Promise<HealthResponse> {
    return this.healthService.check();
  }
}
