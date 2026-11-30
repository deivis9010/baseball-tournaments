import { coreEs } from '../core/i18n/locales/es';
import { mergeMessages } from '../core/i18n/merge-messages';

/**
 * Spanish texts of the app: the generic core texts plus the app's own groups.
 * An app group must not reuse a core group name; `mergeMessages` makes that fail typecheck.
 * This object defines the shape every locale must have.
 */
export const es = mergeMessages(coreEs, {
  app: {
    // The brand is not translated.
    name: 'Pokbol',
    tagline: 'Tu liga, al día',
  },
});

export type Messages = typeof es;
