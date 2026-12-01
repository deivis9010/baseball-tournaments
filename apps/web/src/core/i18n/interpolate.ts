import type { TranslationParams } from './types';

const PLACEHOLDER = /\{(\w+)\}/g;

/**
 * Replaces each `{name}` in the template with the matching param as plain text.
 * Placeholders without a param are left as they are, so a missing value is visible.
 */
export function interpolate(template: string, params?: TranslationParams): string {
  if (!params) {
    return template;
  }
  return template.replace(PLACEHOLDER, (placeholder, name: string) => {
    const value = params[name];
    return value === undefined ? placeholder : String(value);
  });
}
