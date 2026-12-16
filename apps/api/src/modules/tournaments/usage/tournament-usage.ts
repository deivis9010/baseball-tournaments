import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import type { ClientSession, Model } from 'mongoose';
import type { CategoryUsage } from '../../categories/category-usage';
import type { SeasonUsage } from '../../seasons/season-usage';
import { Tournament } from '../schemas/tournament.schema';

/*
 * The tournaments' side of the usage ports of categories and seasons. They are existence queries on
 * the `tournaments` collection (repository work), filtered by the league and run with the caller's
 * session, so the delete transaction of a category or season sees the same snapshot it writes in.
 */

/** `CATEGORY_USAGE`: a category is in use while any tournament of the league references it. */
@Injectable()
export class TournamentCategoryUsage implements CategoryUsage {
  constructor(@InjectModel(Tournament.name) private readonly tournamentModel: Model<Tournament>) {}

  async isInUse(leagueId: string, categoryId: string, session: ClientSession): Promise<boolean> {
    return (await this.tournamentModel.exists({ leagueId, categoryId }).session(session).exec()) !== null;
  }
}

/** `SEASON_USAGE`: a season has tournaments while any tournament of the league points to it. */
@Injectable()
export class TournamentSeasonUsage implements SeasonUsage {
  constructor(@InjectModel(Tournament.name) private readonly tournamentModel: Model<Tournament>) {}

  async hasTournaments(leagueId: string, seasonId: string, session: ClientSession): Promise<boolean> {
    return (await this.tournamentModel.exists({ leagueId, seasonId }).session(session).exec()) !== null;
  }
}
