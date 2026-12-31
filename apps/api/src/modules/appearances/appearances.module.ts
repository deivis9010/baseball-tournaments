import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { AppearancesRepository } from './appearances.repository';
import { AppearancesService } from './appearances.service';
import { Appearance, AppearanceSchema } from './schemas/appearance.schema';

/**
 * The players' appearances in the games. No controller yet: the publication of a game (`GameReportsModule`)
 * writes them through the exported `AppearancesService`; this module imports no other domain module, so
 * there is no module cycle.
 */
@Module({
  imports: [MongooseModule.forFeature([{ name: Appearance.name, schema: AppearanceSchema }])],
  providers: [AppearancesRepository, AppearancesService],
  exports: [AppearancesService],
})
export class AppearancesModule {}
