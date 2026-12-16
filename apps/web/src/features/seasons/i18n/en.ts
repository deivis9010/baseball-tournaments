import type { SeasonsMessages } from './es';

/** English texts of the seasons feature. Typed against the Spanish shape: a missing key fails typecheck. */
export const seasonsEn: SeasonsMessages = {
  description:
    'The seasons of the league, one per year. The board closes each season by hand once its games are over; a closed season accepts no new tournaments.',
  readOnly: 'You can view the seasons; only the board can change them.',
  loading: 'Loading the seasons…',
  retry: 'Try again',
  empty: 'There are no seasons yet.',
  defaultName: 'Season {year}',
  year: 'Year {year}',
  keep: 'Cancel',
  status: {
    planned: 'Planned',
    active: 'Active',
    finished: 'Closed',
  },
  yearEnded: {
    board: 'The year {year} has ended. Close the season once its pending games are played.',
    readOnly: 'The year {year} has ended. The board will close the season once its pending games are played.',
  },
  pagination: {
    label: 'Season pages',
    previous: 'Previous',
    next: 'Next',
    status: 'Page {page} of {pages}',
  },
  actions: {
    create: 'New season',
    edit: 'Rename',
    activate: 'Activate',
    finish: 'Close season',
    delete: 'Delete',
  },
  form: {
    createTitle: 'New season',
    editTitle: 'Rename the season',
    year: 'Year',
    yearHelp: 'Between {min} and {max}. It cannot change later.',
    fixedYear: 'Year {year} (it cannot change).',
    name: 'Name (optional)',
    nameHelp: 'Up to {max} characters. Without a name it shows “{label}”.',
    save: 'Save',
    saving: 'Saving…',
    cancel: 'Cancel',
    problems: {
      yearRequired: 'Enter the year of the season.',
      yearRange: 'Enter a whole year between {min} and {max}.',
      nameMaxLength: 'The name can have up to {max} characters.',
    },
  },
  confirmFinish: {
    question: 'Close “{name}”? It will accept no new tournaments and cannot be reopened.',
    confirm: 'Yes, close it',
    finishing: 'Closing…',
  },
  confirmDelete: {
    question: 'Delete “{name}”? This cannot be undone.',
    confirm: 'Yes, delete',
    deleting: 'Deleting…',
  },
  done: {
    created: '“{name}” was created.',
    updated: '“{name}” was saved.',
    activated: '“{name}” was activated.',
    finished: '“{name}” was closed.',
    deleted: '“{name}” was deleted.',
  },
};
