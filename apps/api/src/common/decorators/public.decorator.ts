import { type CustomDecorator, SetMetadata } from '@nestjs/common';

/** Metadata key set by `@Public()`. */
export const IS_PUBLIC_KEY = 'isPublic';

/**
 * Marks a route (or a whole controller) as reachable without a session. Every other endpoint is
 * protected by default, so each use of this marker is reviewed.
 *
 * The global `SessionGuard` and `AccessPolicyGuard` (core/auth) read it with
 * `Reflector.getAllAndOverride` (route before controller) and let these routes through without a
 * session. A public route must not declare an access policy as well.
 */
export const Public = (): CustomDecorator => SetMetadata(IS_PUBLIC_KEY, true);
