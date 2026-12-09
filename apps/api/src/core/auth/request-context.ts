import { isSafeRequestId } from '../../common/logging/request-id';
import type { AuditContext } from '../audit-log/audit-actor';
import type { AuthRequestContext } from './auth.types';
import type { AuthenticatedUser } from './authenticated-user';

/** The part of the Express request the auth controllers read: the pino-http id and the `Cookie` header. */
export interface AuthRequest {
  readonly id?: unknown;
  readonly headers: { readonly cookie?: string };
}

/** The request id set by pino-http, only when it has the shape the audit log accepts. */
export function contextOf(req: AuthRequest): AuthRequestContext {
  return typeof req.id === 'string' && isSafeRequestId(req.id) ? { requestId: req.id } : {};
}

/** The audit context of an action by the signed-in `user`: the account as actor and the request id. */
export function auditContextOf(user: Pick<AuthenticatedUser, 'id'>, req: AuthRequest): AuditContext {
  return { actor: { type: 'user', id: user.id }, ...contextOf(req) };
}
