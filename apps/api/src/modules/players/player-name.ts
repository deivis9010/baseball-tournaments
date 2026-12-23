/**
 * The form of a name that is stored to search and sort (`normalizedName`), also applied to the search
 * text so both sides compare alike: lowercase, no accents (`ñ` becomes `n`), and every run of spaces as
 * one space. Control characters count as spaces: a null character would make MongoDB reject the query.
 */
export function normalizeName(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[\s\p{Cc}]+/gu, ' ')
    .trim();
}

/** The `normalizedName` of a player: first name, then last name. */
export function playerNormalizedName(name: { readonly firstName: string; readonly lastName: string }): string {
  return normalizeName(`${name.firstName} ${name.lastName}`);
}

/** The distinct normalized words of a search text; none for a text without words. */
export function searchWordsOf(search: string): string[] {
  return [...new Set(normalizeName(search).split(' '))].filter((word) => word !== '');
}
