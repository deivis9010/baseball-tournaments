import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { AppConfigService } from '../config/app-config.service';
import { AppConfigModule } from '../config/config.module';
import {
  buildMongooseOptions,
  MONGOOSE_CONNECTION_OVERRIDES,
  type MongooseConnectionOverrides,
} from './mongoose-options';

/**
 * The app's MongoDB connection (the default Mongoose connection), with the URI of the validated
 * config. Feature modules register their schemas with `MongooseModule.forFeature`. Options,
 * protections and startup behavior are documented in `buildMongooseOptions`.
 */
@Module({
  imports: [
    MongooseModule.forRootAsync({
      imports: [AppConfigModule],
      // The overrides are optional: only a context that provides them globally (the `sync-indexes`
      // command, `IndexSyncModule`) changes anything; the API provides none.
      inject: [AppConfigService, { token: MONGOOSE_CONNECTION_OVERRIDES, optional: true }],
      useFactory: (config: AppConfigService, overrides?: MongooseConnectionOverrides) =>
        buildMongooseOptions(config, overrides),
    }),
  ],
})
export class DatabaseModule {}
