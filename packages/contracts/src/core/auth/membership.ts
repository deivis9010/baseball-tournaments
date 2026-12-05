/**
 * Optional narrowing of a membership to one resource inside the organization, for example
 * `{ type: 'team', id }`. Generic on purpose: the domain decides which `type` values exist and what
 * they mean.
 */
export interface MembershipScope {
  readonly type: string;
  readonly id: string;
}

/**
 * A role held by an account inside one organization. The generic code only knows that an
 * organization exists; the domain supplies the role union as `TRole` (for example the league roles).
 * One account may hold several memberships.
 */
export interface Membership<TRole extends string> {
  readonly organizationId: string;
  readonly role: TRole;
  /** Absent when the role applies to the whole organization. */
  readonly scope?: MembershipScope;
}
