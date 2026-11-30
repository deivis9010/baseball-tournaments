/** Generic (core) texts in Spanish. This object defines the shape every core locale must have. */
export const coreEs = {
  language: {
    label: 'Idioma',
    // Language names are written in their own language, so they are the same in every locale.
    names: {
      es: 'Español',
      en: 'English',
    },
  },
};

export type CoreMessages = typeof coreEs;
