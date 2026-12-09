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
  nav: {
    home: 'Inicio',
    admin: 'Administración',
    publicSite: 'Sitio público',
    account: 'Mi cuenta',
  },
  home: {
    title: 'Inicio',
    description:
      'Pronto podrás consultar aquí el calendario, los resultados, las posiciones y las estadísticas del torneo.',
  },
  admin: {
    title: 'Administración',
    description: 'Aquí administrarás la liga, los torneos, los equipos y los partidos. Disponible pronto.',
    notFound: {
      home: 'Ir a administración',
    },
  },
  // Names of the league roles (`LEAGUE_ROLES`), shown by "my account" through `app/role-labels.ts`.
  roles: {
    board: 'Directivo',
    scorer: 'Anotador',
    manager: 'Manager',
  },
});

export type Messages = typeof es;
