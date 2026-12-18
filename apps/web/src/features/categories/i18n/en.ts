import type { CategoriesMessages } from './es';

/** English texts of the categories feature. Typed against the Spanish shape: a missing key fails typecheck. */
export const categoriesEn: CategoriesMessages = {
  description:
    'The categories of the league, for example Aluminum or Wood. A category used by a tournament is deactivated instead of deleted.',
  readOnly: 'You can view the categories; only the board can change them.',
  loading: 'Loading the categories…',
  retry: 'Try again',
  empty: 'There are no categories to show.',
  inactive: 'Inactive',
  filter: {
    label: 'Show',
    all: 'All',
    active: 'Active',
    inactive: 'Inactive',
  },
  pagination: {
    label: 'Category pages',
    previous: 'Previous',
    next: 'Next',
    status: 'Page {page} of {pages}',
  },
  actions: {
    create: 'New category',
    edit: 'Edit',
    deactivate: 'Deactivate',
    reactivate: 'Reactivate',
    delete: 'Delete',
  },
  form: {
    createTitle: 'New category',
    editTitle: 'Edit category',
    name: 'Name',
    nameHelp: 'Required, up to {max} characters.',
    slug: 'Identifier (optional)',
    slugHelp:
      'For web addresses: lowercase letters, digits and hyphens, 2 to 60 characters. For example: aluminum-2027.',
    description: 'Description (optional)',
    descriptionHelp: 'Up to {max} characters.',
    save: 'Save',
    saving: 'Saving…',
    cancel: 'Cancel',
    problems: {
      nameRequired: 'Enter the name of the category.',
      nameMaxLength: 'The name can have up to {max} characters.',
      slugPattern:
        'Use 2 to 60 lowercase letters without accents, digits and hyphens, with no hyphen at either end. For example: aluminum-2027.',
      descriptionMaxLength: 'The description can have up to {max} characters.',
    },
  },
  confirmDelete: {
    question: 'Delete the category “{name}”? This cannot be undone.',
    confirm: 'Yes, delete',
    deleting: 'Deleting…',
    deactivateInstead: 'Deactivate it',
    deactivating: 'Deactivating…',
    cancel: 'Cancel',
  },
  done: {
    created: 'The category “{name}” was created.',
    updated: 'The category “{name}” was saved.',
    deactivated: 'The category “{name}” was deactivated.',
    reactivated: 'The category “{name}” was reactivated.',
    deleted: 'The category “{name}” was deleted.',
  },
};
