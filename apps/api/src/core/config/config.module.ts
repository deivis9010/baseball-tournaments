import { Global, Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { AppConfigService } from './app-config.service';
import { shouldIgnoreEnvFile } from './env-file';
import { validateEnv } from './validate-env';

/**
 * Loads and validates the environment once, at startup. A local `.env` file is read only in
 * development; in production and tests the variables come only from the real environment.
 * This folder is the only place allowed to read `process.env`.
 */
@Global()
@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      validate: validateEnv,
      ignoreEnvFile: shouldIgnoreEnvFile(process.env.NODE_ENV),
    }),
  ],
  providers: [AppConfigService],
  exports: [AppConfigService],
})
export class AppConfigModule {}
