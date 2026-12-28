import type { TeamManagersMessages } from './es';

/** English texts of the team managers feature. Typed against the Spanish shape: a missing key fails typecheck. */
export const teamManagersEn: TeamManagersMessages = {
  title: 'Managers of {name}',
  titleLoading: 'Team managers',
  back: 'Back to teams',
  description:
    'Managers see their team on the league home. Assign an account that already exists; accounts are created by the platform administrator.',
  inactiveTeam: 'The team is deactivated: managers cannot be assigned to it. You can remove the ones it has.',
  loading: 'Loading the managers…',
  retry: 'Try again',
  empty: 'This team has no managers yet.',
  emptyActive: 'This team has no managers yet. Assign the first one.',
  assign: 'Assign manager',
  inactiveAccount: 'Account deactivated',
  since: 'Assigned: {date}',
  remove: 'Remove',
  confirmRemove: {
    question: 'Remove {name} as manager of {team}? They will stop seeing the team on their next action.',
    confirm: 'Yes, remove',
    removing: 'Removing…',
    cancel: 'Cancel',
  },
  form: {
    title: 'Assign manager',
    email: 'Account email',
    help: 'The exact email the person signs in with.',
    required: 'Enter the account email.',
    invalid: 'Enter a valid email, for example name@domain.com.',
    search: 'Search',
    searching: 'Searching the account…',
    valid: 'Valid account: {name}. You can assign it.',
    notValid: 'There is no active account with that email. It cannot be assigned.',
    submit: 'Assign',
    submitting: 'Assigning…',
    cancel: 'Cancel',
  },
  errors: {
    USER_NOT_FOUND: 'There is no active account with that email. Check the email or ask for the account to be created.',
    MEMBERSHIP_EXISTS: 'That account already manages this team.',
    TEAM_INACTIVE: 'The team is deactivated. Reactivate it in Teams to assign managers.',
  },
  done: {
    assigned: '{name} was assigned as manager.',
    removed: '{name} was removed as manager.',
    alreadyRemoved: 'That manager was no longer assigned. We updated the list.',
  },
};
