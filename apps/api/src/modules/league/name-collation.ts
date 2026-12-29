/**
 * Collation of the names that are unique per league (categories, venues, umpires, teams): Spanish rules at
 * strength 2, so case is ignored ("Aluminio" and "ALUMINIO" are the same name) while accents still
 * count ("Alumínio" is another name). The unique `{ leagueId, name }` index of each collection uses it,
 * and every query that filters or sorts by name passes the same one, so it matches what the index
 * enforces (and can use the index). Slugs keep the binary comparison: `SLUG_PATTERN` is lowercase only.
 * The players' index and list use it too, over a name already without accents and not unique.
 */
export const NAME_COLLATION = { locale: 'es', strength: 2 } as const;
