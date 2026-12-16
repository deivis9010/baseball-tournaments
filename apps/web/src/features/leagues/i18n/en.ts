import type { LeaguesMessages } from './es';

/** English texts of the leagues feature. Typed against the Spanish shape: a missing key fails typecheck. */
export const leaguesEn: LeaguesMessages = {
  picker: {
    title: 'Choose a league',
    description: 'Select the league you want to manage.',
    loading: 'Loading the leagues…',
    empty: 'There are no leagues yet.',
    inactive: 'Inactive',
    retry: 'Try again',
  },
  home: {
    loading: 'Loading the league…',
    description: 'Choose what you want to manage in this league.',
    sections: 'League sections',
    fallbackName: 'League',
  },
  sections: {
    categories: 'Categories',
    seasons: 'Seasons',
    tournaments: 'Tournaments',
    venues: 'Venues',
    teams: 'Teams',
  },
  placeholder: {
    description: 'This section will be available soon.',
    back: 'Back to the league',
  },
  unavailable: {
    title: 'We could not open the league',
    back: 'Choose another league',
  },
};
