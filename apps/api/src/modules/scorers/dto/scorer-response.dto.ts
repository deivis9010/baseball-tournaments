import type { ScorerResponse } from '@baseball-tournaments/contracts/baseball';
import type { RoleMemberRecord } from '../../../core/organizations/organizations.types';

/** Builds the response field by field: the account's user id, display name (when set) and email, nothing else. */
export function toScorerResponse(record: RoleMemberRecord): ScorerResponse {
  return {
    userId: record.userId,
    ...(record.displayName === undefined ? {} : { displayName: record.displayName }),
    email: record.email,
  };
}
