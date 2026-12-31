import type { MyGamesMessages } from './es';

/** English texts of the scorer's "my games" feature. Typed against the Spanish shape: a missing key fails typecheck. */
export const myGamesEn: MyGamesMessages = {
  title: 'My games',
  back: 'Back to the league',
  description: 'The games the board assigned you to score, in every tournament of the league.',
  loading: 'Loading your games…',
  retry: 'Try again',
  card: {
    title: 'My games',
    description: 'The games you have to score, the returned ones and the submitted ones.',
  },
  groups: {
    toCapture: 'To capture',
    returned: 'Returned',
    submitted: 'Submitted',
  },
  empty: {
    toCapture: 'You have no games to capture.',
    returned: 'You have no games returned by the board.',
    submitted: 'You have no submitted games waiting for review.',
  },
  when: '{date}, {time}',
  home: 'Home',
  away: 'Away',
  venue: 'Venue: {name}',
  capture: 'Capture',
  captureLabel: 'Capture {away} at {home}, {date}',
  tournament: 'Tournament: {name}',
};
