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
  assign: 'Assign role',
  remove: 'Remove',
  removeFor: 'Remove {role} from {name}',
  confirmRemove: {
    question: 'Remove the {role} role from {name}? They can no longer use it from now on.',
    lastBoard:
      'This is the last board member of the league: nobody in the league can manage its teams and tournaments until you assign another one.',
    confirm: 'Confirm',
    removing: 'Removing…',
    cancel: 'Cancel',
  },
  form: {
    title: 'Assign a role',
    search: 'Account email',
    searchHelp: 'Type the start of the email and press Search. The person must already have an account.',
    searchSubmit: 'Search',
    searching: 'Searching accounts…',
    noResults: 'No account has an email that starts like that. Check the search.',
    found: 'We found {count} accounts.',
    moreResults: 'Only the first {count} are shown. Type more of the email to narrow it down.',
    accounts: 'Account',
    accountRequired: 'Search for and choose an active account.',
    role: 'Role',
    roleRequired: 'Choose a role.',
    submit: 'Assign',
    submitting: 'Assigning…',
    cancel: 'Cancel',
    constraints: {
      isOrganizationRole: 'That role does not exist in the league. Choose Board member or Scorer.',
    },
  },
  done: {
    assigned: '{name} now has the {role} role in the league. They will see it the next time they sign in.',
    removed:
      'The {role} role was removed from {name}. They can no longer use it; if they have the app open, it will be up to date on their next sign in.',
    alreadyRemoved: '{name} no longer had the {role} role. We updated the list.',
  },
  errors: {
    MEMBERSHIP_EXISTS: 'That account already has that role in the league.',
    USER_NOT_FOUND: 'We could not find that account. Search for it again.',
    USER_INACTIVE: 'That account is deactivated. Reactivate it in Accounts before giving it a role.',
  },
  card: {
    title: 'League roles',
    description: 'The board and the scorers, with their accounts.',
  },
};
