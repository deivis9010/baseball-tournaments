import type { TeamEntriesMessages } from './es';

/** English texts of the team entries feature. Typed against the Spanish shape: a missing key fails typecheck. */
export const teamEntriesEn: TeamEntriesMessages = {
  title: 'Teams of {name}',
  titleLoading: 'Tournament teams',
  back: 'Back to tournaments',
  description: 'The teams registered in the tournament. Each team is registered only once.',
  readOnly: 'You can view the registered teams; only the board can register teams.',
  closedFinished: 'The tournament is finished: teams can no longer be registered.',
  closedCancelled: 'The tournament is cancelled: teams can no longer be registered.',
  loading: 'Loading the tournament teams…',
  retry: 'Try again',
  empty: 'No teams are registered in this tournament yet.',
  emptyWriter: 'No teams are registered in this tournament yet. Register the first one.',
  joinedOn: 'Registered on {date}',
  roster: 'See roster',
  register: 'Register team',
  form: {
    title: 'Register team',
    team: 'Team',
    choose: 'Choose a team',
    help: 'Only the active teams not yet registered in the tournament are listed.',
    required: 'Choose the team you want to register.',
    noneAvailable:
      'Every active team is already registered. To register another one, create or reactivate it in Teams.',
    submit: 'Register',
    submitting: 'Registering…',
    cancel: 'Cancel',
  },
  done: 'The team “{name}” was registered.',
};
