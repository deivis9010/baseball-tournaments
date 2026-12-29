import type { UmpiresMessages } from './es';

/** English texts of the umpires feature. Typed against the Spanish shape: a missing key fails typecheck. */
export const umpiresEn: UmpiresMessages = {
  description: 'The umpires of the league. An umpire is deactivated instead of deleted.',
  readOnly: 'You can view the umpires; only the board can change them.',
  loading: 'Loading the umpires…',
  retry: 'Try again',
  empty: 'There are no umpires to show.',
  inactive: 'Inactive',
  filter: {
    label: 'Show',
    all: 'All',
    active: 'Active',
    inactive: 'Inactive',
  },
  pagination: {
    label: 'Umpire pages',
    previous: 'Previous',
    next: 'Next',
    status: 'Page {page} of {pages}',
  },
  actions: {
    create: 'New umpire',
    edit: 'Edit',
    deactivate: 'Deactivate',
    reactivate: 'Reactivate',
  },
  form: {
    createTitle: 'New umpire',
    editTitle: 'Edit umpire',
    name: 'Name',
    nameHelp: 'Only the name; no phone or personal data. Required, up to {max} characters.',
    save: 'Save',
    saving: 'Saving…',
    cancel: 'Cancel',
    problems: {
      nameRequired: 'Enter the name of the umpire.',
      nameMaxLength: 'The name can have up to {max} characters.',
    },
  },
  done: {
    created: 'The umpire “{name}” was created.',
    updated: 'The umpire “{name}” was saved.',
    deactivated: 'The umpire “{name}” was deactivated.',
    reactivated: 'The umpire “{name}” was reactivated.',
  },
};
