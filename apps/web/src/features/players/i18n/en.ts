import type { PlayersMessages } from './es';

/** English texts of the players feature. Typed against the Spanish shape: a missing key fails typecheck. */
export const playersEn: PlayersMessages = {
  description: 'The people who play in the league. Two players may have the same name.',
  readOnly: 'You can view the players; only the board can change them.',
  loading: 'Loading the players…',
  retry: 'Try again',
  empty: 'There are no players yet.',
  emptyCreate: 'There are no players yet. Add the first one.',
  bats: 'Bats',
  throws: 'Throws',
  unknown: 'Not specified',
  handedness: {
    right: 'Right',
    left: 'Left',
    switch: 'Both',
  },
  search: {
    label: 'Search by name',
    submit: 'Search',
    clear: 'Show all',
    results: 'Results for “{query}”: {total}',
    noResults: 'No player matches “{query}”.',
  },
  pagination: {
    label: 'Player pages',
    previous: 'Previous',
    next: 'Next',
    status: 'Page {page} of {pages}',
  },
  actions: {
    create: 'New player',
    edit: 'Edit',
  },
  detail: {
    titleLoading: 'Player',
    loading: 'Loading the player…',
    back: 'Back to the players',
  },
  form: {
    createTitle: 'New player',
    editTitle: 'Edit player',
    firstName: 'First name',
    lastName: 'Last name',
    nameHelp: 'Required, up to {max} characters.',
    bats: 'Bats (optional)',
    throws: 'Throws (optional)',
    save: 'Save',
    saving: 'Saving…',
    cancel: 'Cancel',
    problems: {
      firstNameRequired: 'Enter the first name of the player.',
      lastNameRequired: 'Enter the last name of the player.',
      maxLength: 'It can have up to {max} characters.',
    },
  },
  done: {
    created: '“{name}” was added.',
    updated: 'The details of “{name}” were saved.',
  },
};
