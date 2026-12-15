/**
 * URL-safe identifier of a category, tournament or team: lowercase letters and digits, words joined by
 * single hyphens, 2 to 60 characters, no hyphen at either end. For example `aluminum-2026`.
 */
export const SLUG_PATTERN = /^(?=.{2,60}$)[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** A color as `#rrggbb` (six hex digits, either case), for example `#1a2B3c`. */
export const HEX_COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/;
