import type { ClientSession } from 'mongoose';

/**
 * Port that tells whether anything references a category (today: tournaments). `CategoriesService`
 * asks it inside the delete transaction, so the module that owns the references provides the real
 * implementation under `CATEGORY_USAGE` without changing the service
 * (`TournamentCategoryUsage`, bound by `TournamentUsageModule`).
 */
export interface CategoryUsage {
  /** True when something in `leagueId` references `categoryId`. Reads with `session` (the delete's transaction). */
  isInUse(leagueId: string, categoryId: string, session: ClientSession): Promise<boolean>;
}

/** Injection token of the `CategoryUsage` port. */
export const CATEGORY_USAGE = Symbol('CategoryUsage');
