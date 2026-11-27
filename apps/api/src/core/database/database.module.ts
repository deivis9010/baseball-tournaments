import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { AppConfigService } from '../config/app-config.service';
import { AppConfigModule } from '../config/config.module';
import { buildMongooseOptions } from './mongoose-options';

/**
 * The app's MongoDB connection (the default Mongoose connection), with the URI of the validated
 * config. Feature modules register their schemas with `MongooseModule.forFeature`. Options,
 * protections and startup behavior are documented in `buildMongooseOptions`.
 */
@Module({
  imports: [
    MongooseModule.forRootAsync({
      imports: [AppConfigModule],
      inject: [AppConfigService],
      useFactory: buildMongooseOptions,
    }),
  ],
})
export class DatabaseModule {}
