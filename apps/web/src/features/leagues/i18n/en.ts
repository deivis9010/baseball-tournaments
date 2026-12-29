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
    umpires: 'Umpires',
    teams: 'Teams',
    players: 'Players',
  },
  myTeams: {
    title: 'My team',
    loading: 'Loading your teams…',
    retry: 'Try again',
    empty: 'You have no teams assigned in this league yet. Ask the board to assign you.',
    noTournaments: 'Not registered in an open tournament yet.',
    tournaments: 'Tournaments of {name}',
    roster: 'Roster',
  },
  unavailable: {
    title: 'We could not open the league',
    back: 'Choose another league',
  },
};
