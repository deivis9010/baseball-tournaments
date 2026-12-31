import { Injectable } from '@nestjs/common';
import type { ClientSession } from 'mongoose';
import { AppearancesRepository } from './appearances.repository';
import type { AppearanceData } from './appearances.types';

/**
 * The appearances of the players in the games (`docs/domain/rules.md`, eligibility for playoffs). For now
 * only the publication of a game writes them, inside its own transaction; nothing reads them over HTTP
 * yet (the eligibility counter comes later).
 */
@Injectable()
export class AppearancesService {
  constructor(private readonly repository: AppearancesRepository) {}

  /**
   * Stores the appearances of a published game in the caller's transaction. A player already counted in
   * that game → `DuplicateKeyError` (the caller turns it into its own conflict).
   */
  recordForGame(appearances: readonly AppearanceData[], session: ClientSession): Promise<void> {
    return this.repository.insertMany(appearances, session);
  }
}
