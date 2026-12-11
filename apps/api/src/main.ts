import 'reflect-metadata';
import type { NestApplicationOptions } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Logger } from 'nestjs-pino';
import { AppModule } from './app.module';
import { configureApp } from './core/bootstrap/configure-app';
import { logStartupWarnings } from './core/bootstrap/startup-warnings';
import { AppConfigService } from './core/config/app-config.service';

async function bootstrap(): Promise<void> {
  // Startup logs are buffered until the pino logger is in place, so every line is structured.
  // The body parser is off here because `configureApp` registers it with our size limit.
  const options: Pick<NestApplicationOptions, 'bufferLogs' | 'bodyParser'> = { bufferLogs: true, bodyParser: false };
  const app = await NestFactory.create<NestExpressApplication>(AppModule, options);
  app.useLogger(app.get(Logger));
  const config = app.get(AppConfigService);
  configureApp(app, config);
  await app.listen(config.port);
  const logger = app.get(Logger);
  logger.log(`API (${config.nodeEnv}) listening on http://localhost:${String(config.port)}/api`, 'Bootstrap');
  if (config.nodeEnv === 'development') {
    logger.log(`Swagger at http://localhost:${String(config.port)}/api/docs`, 'Bootstrap');
  }
  logStartupWarnings(config, logger);
}

void bootstrap();
