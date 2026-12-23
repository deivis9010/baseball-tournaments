import type { TeamsMessages } from './es';

/** English texts of the teams feature. Typed against the Spanish shape: a missing key fails typecheck. */
export const teamsEn: TeamsMessages = {
  description: 'The teams of the league with their colors. A team is deactivated instead of deleted.',
  readOnly: 'You can view the teams; only the board can change them.',
  loading: 'Loading the teams…',
  retry: 'Try again',
  empty: 'There are no teams to show.',
  inactive: 'Inactive',
  primaryColor: 'Primary color: {color}',
  secondaryColor: 'Secondary color: {color}',
  filter: {
    label: 'Show',
    all: 'All',
    active: 'Active',
    inactive: 'Inactive',
  },
  pagination: {
    label: 'Team pages',
    previous: 'Previous',
    next: 'Next',
    status: 'Page {page} of {pages}',
  },
  actions: {
    create: 'New team',
    edit: 'Edit',
    deactivate: 'Deactivate',
    reactivate: 'Reactivate',
    managers: 'Managers of {name}',
  },
  form: {
    createTitle: 'New team',
    editTitle: 'Edit team',
    name: 'Name',
    nameHelp: 'Required, up to {max} characters.',
    slug: 'Identifier',
    slugHelp:
      'For web addresses: lowercase letters, digits and hyphens, 2 to 60 characters. For example: downtown-lions.',
    primary: 'Primary color',
    primaryPicker: 'Pick the primary color',
    secondary: 'Secondary color (optional)',
    secondaryPicker: 'Pick the secondary color',
    colorHelp: 'Pick the color or type it as #rrggbb, for example #1a2b3c.',
    secondaryHelp: 'Pick the color or type it as #rrggbb. Leave it empty if the team has none.',
    save: 'Save',
    saving: 'Saving…',
    cancel: 'Cancel',
    problems: {
      nameRequired: 'Enter the name of the team.',
      nameMaxLength: 'The name can have up to {max} characters.',
      slugRequired: 'Enter the identifier of the team.',
      slugPattern:
        'Use 2 to 60 lowercase letters without accents, digits and hyphens, with no hyphen at either end. For example: downtown-lions.',
      colorRequired: 'Pick the primary color.',
      colorPattern: 'Type the color as # and six hex digits, for example #1a2b3c.',
    },
  },
  done: {
    created: 'The team “{name}” was created.',
    updated: 'The team “{name}” was saved.',
    deactivated: 'The team “{name}” was deactivated.',
    reactivated: 'The team “{name}” was reactivated.',
  },
};
