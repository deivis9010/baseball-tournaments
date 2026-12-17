import type { VenuesMessages } from './es';

/** English texts of the venues feature. Typed against the Spanish shape: a missing key fails typecheck. */
export const venuesEn: VenuesMessages = {
  description: 'The venues where the league plays its games. A venue is deactivated instead of deleted.',
  readOnly: 'You can view the venues; only the board can change them.',
  loading: 'Loading the venues…',
  retry: 'Try again',
  empty: 'There are no venues to show.',
  inactive: 'Inactive',
  map: 'View on the map',
  newTab: '(opens in a new tab)',
  filter: {
    label: 'Show',
    all: 'All',
    active: 'Active',
    inactive: 'Inactive',
  },
  pagination: {
    label: 'Venue pages',
    previous: 'Previous',
    next: 'Next',
    status: 'Page {page} of {pages}',
  },
  actions: {
    create: 'New venue',
    edit: 'Edit',
    deactivate: 'Deactivate',
    reactivate: 'Reactivate',
  },
  form: {
    createTitle: 'New venue',
    editTitle: 'Edit venue',
    name: 'Name',
    nameHelp: 'Required, up to {max} characters.',
    address: 'Address (optional)',
    addressHelp: 'Up to {max} characters.',
    locationLegend: 'Location on the map (optional)',
    locationHelp:
      'Both coordinates together, in decimal degrees. You can copy them from a maps app. Leave both empty to remove the location.',
    latitude: 'Latitude',
    latitudeHelp: 'From {min} to {max}. For example: 20.97',
    longitude: 'Longitude',
    longitudeHelp: 'From {min} to {max}. For example: -89.62',
    save: 'Save',
    saving: 'Saving…',
    cancel: 'Cancel',
    problems: {
      nameRequired: 'Enter the name of the venue.',
      nameMaxLength: 'The name can have up to {max} characters.',
      addressMaxLength: 'The address can have up to {max} characters.',
      latitudeInvalid: 'Enter the latitude as a decimal number between {min} and {max}.',
      longitudeInvalid: 'Enter the longitude as a decimal number between {min} and {max}.',
      coordinatesTogether: 'Enter both coordinates or leave both empty.',
    },
  },
  done: {
    created: 'The venue “{name}” was created.',
    updated: 'The venue “{name}” was saved.',
    deactivated: 'The venue “{name}” was deactivated.',
    reactivated: 'The venue “{name}” was reactivated.',
  },
};
