/**
 * Makes what is typed in an identifier (slug) field valid while typing: lowercase, no accents, spaces and
 * underscores become hyphens, any other character is dropped and repeated hyphens collapse. So an
 * uppercase letter or a space never reaches the API, and the form shows no error for them.
 *
 * A hyphen at the end is kept, so the user can keep typing ("mi-" then "norte" gives "mi-norte"); it is
 * the only thing left for `finishSlugInput` to remove before the form checks and sends the value.
 */
export function toSlugInput(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/[\s_]+/g, '-')
    .replace(/[^a-z0-9-]/g, '')
    .replace(/-{2,}/g, '-')
    .replace(/^-+/, '');
}

/** The value as it is sent: an input typed by the user ends without the hyphen `toSlugInput` kept for typing. */
export function finishSlugInput(text: string): string {
  return text.trim().replace(/-+$/, '');
}
