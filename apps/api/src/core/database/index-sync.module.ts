import { type DynamicModule, Module, type Type } from '@nestjs/common';
import { IndexSyncService } from './index-sync.service';
import { MONGOOSE_CONNECTION_OVERRIDES, type MongooseConnectionOverrides } from './mongoose-options';

/**
 * Compiling a model writes nothing in this context: no empty collection (`autoCreate`) and no index
 * (`autoIndex`), in any environment. So the diff mode is read-only, and only `--apply` writes.
 */
export const INDEX_SYNC_CONNECTION_OVERRIDES: MongooseConnectionOverrides = { autoCreate: false, autoIndex: false };

/**
 * Root module of the `sync-indexes` command: the given application module (the composition root
 * passes `AppModule`, so every model the app registers is on the connection and none can be
 * forgotten) plus `IndexSyncService`. The core never names the app module itself (ADR 0004).
 *
 * Global, so that `DatabaseModule` (inside the app module) sees `MONGOOSE_CONNECTION_OVERRIDES`
 * and opens the connection with `INDEX_SYNC_CONNECTION_OVERRIDES`. The API never loads this module.
 */
@Module({})
export class IndexSyncModule {
  static forApp(appModule: Type<unknown>): DynamicModule {
    return {
      module: IndexSyncModule,
      global: true,
      imports: [appModule],
      providers: [
        IndexSyncService,
        { provide: MONGOOSE_CONNECTION_OVERRIDES, useValue: INDEX_SYNC_CONNECTION_OVERRIDES },
      ],
      exports: [IndexSyncService, MONGOOSE_CONNECTION_OVERRIDES],
    };
  }
}
