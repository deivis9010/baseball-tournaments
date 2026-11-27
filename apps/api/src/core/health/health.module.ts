import { Module } from '@nestjs/common';
import { HealthController } from './health.controller';
import { HealthService } from './health.service';

/** Health check of the API. Uses the default Mongoose connection of `DatabaseModule`. */
@Module({
  controllers: [HealthController],
  providers: [HealthService],
})
export class HealthModule {}
