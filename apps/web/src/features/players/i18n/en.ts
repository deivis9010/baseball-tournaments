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
  identity: {
    title: 'Identity',
    loading: 'Loading the CURP…',
    empty: 'This player has no CURP on record yet.',
    curp: 'CURP',
    maskedReading: 'Hidden, ends in {ending}',
    noticeAccepted: 'Privacy notice accepted',
    noticeAcceptedValue: 'Version {version}, on {date}',
    actions: {
      add: 'Add CURP',
      correct: 'Correct CURP',
    },
    notice: {
      title: 'Privacy notice',
      text: 'Your CURP is used only to identify you as a player and to avoid duplicate records across tournaments. It is not published, not shared with other teams and not used for any other purpose.',
      accept: 'The player has read and accepts this privacy notice.',
    },
    form: {
      addTitle: 'Add CURP',
      correctTitle: 'Correct CURP',
      correctHelp: 'Enter the whole CURP. It will replace the one on record.',
      curp: 'CURP',
      curpHelp: 'The {length} characters, as shown on the document. Once saved, only the end will be visible.',
      save: 'Save CURP',
      problems: {
        required: 'Enter the CURP of the player.',
        notice: 'To save the CURP, the player must accept the privacy notice.',
      },
    },
    done: {
      added: 'The CURP was saved.',
      corrected: 'The CURP was corrected.',
    },
  },
  done: {
    created: '“{name}” was added.',
    updated: 'The details of “{name}” were saved.',
  },
};
