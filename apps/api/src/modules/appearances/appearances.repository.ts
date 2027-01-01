import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import type { ClientSession, Model } from 'mongoose';
import { toDuplicateKeyError } from '../../common/database/duplicate-key-error';
import type { AppearanceData } from './appearances.types';
import { Appearance } from './schemas/appearance.schema';

/**
 * Queries of the `appearances` collection. Ids arrive as valid ObjectId strings. Writes accept an
 * optional `ClientSession`. Reads (the eligibility counter) come later, with their indexes.
 *
 * Scoping (OWASP A01): every appearance carries its `leagueId`, and the reads to come filter by it.
 *
 * Errors: a second appearance of a player in a game → `DuplicateKeyError` (the unique
 * `{leagueId, gameId, playerId}` index). A Mongoose `ValidationError` propagates as it is.
 */
@Injectable()
export class AppearancesRepository {
  constructor(@InjectModel(Appearance.name) private readonly appearanceModel: Model<Appearance>) {}

  /**
   * Stores every appearance of `data` in one ordered insert (the first failure stops it; inside a
   * transaction the caller's abort undoes the rest). Nothing is written for an empty list.
   */
  async insertMany(data: readonly AppearanceData[], session?: ClientSession): Promise<void> {
    if (data.length === 0) return;
    try {
      await this.appearanceModel.insertMany(
        data.map((appearance) => ({ ...appearance })),
        { session: session ?? null, ordered: true },
      );
    } catch (error) {
      throw toDuplicateKeyError(error);
    }
  }

  /** Deletes every appearance of the game of the league (none is fine); returns how many it deleted. */
  async deleteForGame(leagueId: string, gameId: string, session?: ClientSession): Promise<number> {
    const { deletedCount } = await this.appearanceModel.deleteMany({ leagueId, gameId }, { session }).exec();
    return deletedCount;
  }
}
