import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { CATEGORY_USAGE } from '../../categories/category-usage';
import { SEASON_USAGE } from '../../seasons/season-usage';
import { Tournament, TournamentSchema } from '../schemas/tournament.schema';
import { TournamentCategoryUsage, TournamentSeasonUsage } from './tournament-usage';

/**
 * The usage checks tournaments provide to the modules they reference, bound to their ports:
 * `CATEGORY_USAGE` and `SEASON_USAGE`. `CategoriesModule` and `SeasonsModule` import this module, not
 * `TournamentsModule`, which imports them (for `lockActiveCategory` and `lockOpenSeason`): so there is
 * no module cycle. It registers only the `Tournament` model (registering it in `TournamentsModule` too
 * reuses the same compiled model).
 */
@Module({
  imports: [MongooseModule.forFeature([{ name: Tournament.name, schema: TournamentSchema }])],
  providers: [
    { provide: CATEGORY_USAGE, useClass: TournamentCategoryUsage },
    { provide: SEASON_USAGE, useClass: TournamentSeasonUsage },
  ],
  exports: [CATEGORY_USAGE, SEASON_USAGE],
})
export class TournamentUsageModule {}
