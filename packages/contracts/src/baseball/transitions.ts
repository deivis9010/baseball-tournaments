/**
 * Allowed next states of each state of a status. A terminal state maps to an empty list; a state
 * never lists itself or an earlier state, because statuses have no way back.
 */
export type StatusTransitions<S extends string> = Readonly<Record<S, readonly S[]>>;

/**
 * Whether `from` may change to `to` according to `transitions`. A state never changes to itself. An
 * unknown `from` (for example a stored value from a newer release) is never allowed to change.
 */
export function canTransition<S extends string>(transitions: StatusTransitions<S>, from: S, to: S): boolean {
  return Object.hasOwn(transitions, from) && transitions[from].includes(to);
}

/** Body of the change status endpoint of an entity whose statuses are `S`. */
export interface UpdateStatusRequest<S extends string> {
  readonly status: S;
}
