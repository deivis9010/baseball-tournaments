import { Module } from '@nestjs/common';
import { LoggerModule } from 'nestjs-pino';
import { AppConfigService } from '../../core/config/app-config.service';
import { AppConfigModule } from '../../core/config/config.module';
import { buildLoggerParams } from './logger-params';

/**
 * Structured logs (pino) with a request id on every request and response. `PinoLogger` and the
 * Nest `Logger` adapter become available to the whole app (nestjs-pino's module is global).
 */
@Module({
  imports: [
    LoggerModule.forRootAsync({
      imports: [AppConfigModule],
      inject: [AppConfigService],
      useFactory: buildLoggerParams,
    }),
  ],
})
export class AppLoggerModule {}
