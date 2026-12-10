/** Router state that tells "my account" the password was just changed, so it shows the notice. */
export const PASSWORD_CHANGED_STATE = { passwordChanged: true } as const;

/** Narrows the untrusted router state (it survives reloads in the history entry) to that notice. */
export function isPasswordChangedState(value: unknown): boolean {
  return typeof value === 'object' && value !== null && 'passwordChanged' in value && value.passwordChanged === true;
}
