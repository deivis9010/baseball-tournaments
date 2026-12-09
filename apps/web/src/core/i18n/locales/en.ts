import type { CoreMessages } from './es';

/** Generic (core) texts in English. Typed against the Spanish shape: a missing or extra key fails typecheck. */
export const coreEn: CoreMessages = {
  language: {
    label: 'Language',
    names: {
      es: 'Español',
      en: 'English',
    },
  },
  layout: {
    skipToContent: 'Skip to content',
    publicNav: 'Main navigation',
    publicBottomNav: 'Quick links',
    adminNav: 'Administration navigation',
    adminBottomNav: 'Administration quick links',
    adminNotice: 'Administration area',
  },
  session: {
    loading: 'Loading your session…',
    retry: 'Try again',
    signOut: 'Sign out',
  },
  auth: {
    signIn: {
      title: 'Sign in',
      email: 'Email',
      password: 'Password',
      submit: 'Sign in',
      submitting: 'Signing in…',
      emailRequired: 'Enter your email.',
      passwordRequired: 'Enter your password.',
      expired: 'Your session has expired. Sign in again to continue.',
      passwordReset: 'Your password was saved. Sign in with the new password.',
    },
    account: {
      title: 'My account',
      email: 'Email',
      name: 'Name',
      noName: 'No name',
      platformRoles: 'Platform roles',
      organizations: 'Organizations',
      organization: 'Organization {id}',
      noOrganizations: 'Your account has no roles in any organization.',
      unknownRole: 'Unrecognized role ({role})',
      changePassword: 'Change password',
      passwordChanged: 'Your password was changed. We signed you out on your other devices.',
      platformRoleNames: {
        superAdmin: 'Super admin',
      },
    },
    password: {
      newPassword: 'New password',
      confirmPassword: 'Confirm the new password',
      help: 'Use between {min} and {max} characters. A long phrase that is easy for you to remember is a good choice.',
      newRequired: 'Enter the new password.',
      confirmRequired: 'Enter the new password again.',
      mismatch: 'The passwords do not match.',
      constraints: {
        minLength: 'The password must have at least {min} characters.',
        maxLength: 'The password must have at most {max} characters.',
        differsFromEmail: 'The password cannot be your email.',
        differsFromCurrent: 'The new password must be different from the current one.',
      },
    },
    changePassword: {
      title: 'Change password',
      required: 'You must change your password before you continue.',
      currentPassword: 'Current password',
      currentRequired: 'Enter your current password.',
      submit: 'Save password',
      submitting: 'Saving…',
      cancel: 'Back to my account',
    },
    resetPassword: {
      title: 'Create a password',
      intro: 'Enter the password you will use to sign in.',
      submit: 'Save password',
      submitting: 'Saving…',
      missingToken:
        'This link is incomplete. Open the full link you received or ask the platform administrator for a new one.',
      goToSignIn: 'Go to sign in',
    },
  },
  pages: {
    notFound: {
      title: 'Page not found',
      description: 'The page you are looking for does not exist or has moved.',
      home: 'Go to the home page',
    },
    forbidden: {
      title: 'Access denied',
      description:
        'Your account does not have permission to see this section. If you think this is a mistake, ask the platform administrator for access.',
      home: 'Go to the home page',
    },
    error: {
      title: 'Something went wrong',
      description: 'We could not show this page. Reload it or go back to the home page.',
      reload: 'Reload the page',
      home: 'Go to the home page',
    },
  },
  errors: {
    INTERNAL_ERROR: 'Something went wrong. Please try again in a few minutes.',
    VALIDATION_FAILED: 'Some data is not valid. Please review it and try again.',
    REQUEST_MALFORMED: 'We could not process the request. Reload the page and try again.',
    REQUEST_REJECTED: 'We could not complete the request. Please try again.',
    UNAUTHENTICATED: 'Your session has expired. Please sign in again.',
    FORBIDDEN: 'You do not have permission to do this.',
    CONFLICT: 'The data changed or already exists. Reload the page and try again.',
    ROUTE_NOT_FOUND: 'We could not find what you are looking for. Go back to the home page.',
    PAYLOAD_TOO_LARGE: 'The data you sent is too large. Reduce its size and try again.',
    RATE_LIMIT_EXCEEDED: 'Too many requests. Wait a moment and try again.',
    SERVICE_UNAVAILABLE: 'The service is not available right now. Please try again later.',
    EXAMPLE_NOT_FOUND: 'We could not find the example. It may have been deleted.',
    EXAMPLE_NAME_TAKEN: 'An example with that name already exists. Choose another one.',
    INVALID_CREDENTIALS:
      'The email or password is incorrect, or the account is temporarily locked. Check your details or wait a few minutes and try again.',
    CSRF_CHECK_FAILED: 'We could not verify the request. Reload the page and try again.',
    CURRENT_PASSWORD_INCORRECT: 'The current password is incorrect.',
    PASSWORD_CHANGE_REQUIRED: 'You must change your password before you continue.',
    PASSWORD_CHANGE_CONFLICT:
      'Your password was changed at the same time from somewhere else. Sign in again and check it before you try once more.',
    PASSWORD_SETUP_TOKEN_INVALID:
      'The password setup link is not valid, was already used or has expired. Ask the platform administrator for a new one.',
    USER_NOT_FOUND: 'We could not find the user. It may have been deleted.',
    USER_EMAIL_TAKEN: 'A user with that email already exists. Use another one.',
    LAST_SUPER_ADMIN: 'You cannot deactivate the last active super admin. Activate or appoint another one first.',
    ORGANIZATION_NOT_FOUND: 'We could not find the organization. It may have been deleted.',
    ORGANIZATION_SLUG_TAKEN: 'An organization with that identifier already exists. Choose another one.',
    MEMBERSHIP_NOT_FOUND: 'We could not find that role in the organization. It may have been removed.',
    MEMBERSHIP_EXISTS: 'The user already has that role in the organization.',
    NETWORK_ERROR: 'Cannot reach the server. Check your internet connection and try again.',
    UNEXPECTED_RESPONSE: 'The server sent an unexpected response. Please try again later.',
    LOGOUT_UNCONFIRMED:
      'We signed you out on this device, but we could not confirm it with the server. We will try again the next time you open the app in this tab.',
    UNKNOWN: 'An unexpected error occurred. Please try again.',
    reference: 'Reference: {id}',
  },
};
