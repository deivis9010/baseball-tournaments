import type { TranslationKey } from '../../../core/i18n/types';
import { useTranslation } from '../../../core/i18n/use-translation';
import { hexColorOf } from '../team-form';

export interface ColorSwatchProps {
  /** The color as received; nothing is drawn unless it is a valid `#rrggbb`. */
  color: string | undefined;
  /** Text of the swatch for screen readers, with a `{color}` parameter: the color is also named in text. */
  labelKey: TranslationKey;
}

/**
 * A small square of a team color. The fill comes only from `hexColorOf`, so an invalid or unexpected
 * value is never put in a style: then nothing is drawn. Set through the DOM style property, which the
 * Content Security Policy (`style-src 'self'`) allows.
 */
export function ColorSwatch({ color, labelKey }: ColorSwatchProps) {
  const { t } = useTranslation();
  const hex = hexColorOf(color);
  if (hex === undefined) {
    return null;
  }
  return (
    <span
      role="img"
      aria-label={t(labelKey, { color: hex })}
      className="d-inline-block border border-secondary rounded flex-shrink-0"
      style={{ backgroundColor: hex, width: '1.5rem', height: '1.5rem' }}
    />
  );
}
