import type { LeagueRolesMessages } from './es';

/** English texts of the league roles feature. Typed against the Spanish shape: a missing key fails typecheck. */
export const leagueRolesEn: LeagueRolesMessages = {
  title: 'League roles',
  back: 'Back to the league',
  description: 'Who sits on the board and who scores the games in this league.',
  managers: 'Managers are assigned on each team.',
  managersLink: 'Go to Teams',
  loading: 'Loading the roles…',
  retry: 'Try again',
  inactiveAccount: 'Account deactivated',
  groups: {
    board: 'Board',
    scorer: 'Scorers',
  },
  empty: {
    board: 'This league has no board members yet.',
    scorer: 'This league has no scorers yet.',
  },
  card: {
    title: 'League roles',
    description: 'The board and the scorers, with their accounts.',
  },
};
