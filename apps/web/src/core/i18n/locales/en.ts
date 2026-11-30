import type { CoreMessages } from './es';

/** Generic (core) texts in English. Typed against the Spanish shape: a missing or extra key fails typecheck. */
export const coreEn: CoreMessages = {
  language: {
    label: 'Language',
    names: {
      es: 'Español',
      en: 'English',
    },
  },
};
