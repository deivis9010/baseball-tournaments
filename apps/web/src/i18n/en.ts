import { coreEn } from '../core/i18n/locales/en';
import type { CoreMessages } from '../core/i18n/locales/es';
import { mergeMessages } from '../core/i18n/merge-messages';
import type { Messages } from './es';

/** The app's own groups, without the core ones. */
type AppMessages = Omit<Messages, keyof CoreMessages>;

/** English texts of the app. Typed against the Spanish shape: a missing or extra key fails typecheck. */
export const en: Messages = mergeMessages<CoreMessages, AppMessages>(coreEn, {
  app: {
    name: 'Pokbol',
    tagline: 'Your league, up to date',
  },
  nav: {
    home: 'Home',
    admin: 'Administration',
    publicSite: 'Public site',
  },
  home: {
    title: 'Home',
    description: 'Soon you will find the schedule, results, standings and stats of the tournament here.',
  },
  admin: {
    title: 'Administration',
    description: 'Here you will manage the league, tournaments, teams and games. Coming soon.',
    notFound: {
      home: 'Go to administration',
    },
  },
  account: {
    password: {
      title: 'Change password',
      pending: 'You must change your password before you continue. This screen is coming soon.',
    },
  },
});
