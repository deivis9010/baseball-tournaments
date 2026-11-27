import { type CustomDecorator, SetMetadata } from '@nestjs/common';

/** Metadata key set by `@Public()`. */
export const IS_PUBLIC_KEY = 'isPublic';

/**
 * Marks a route (or a whole controller) as reachable without a session. Every other endpoint is
 * protected by default, so each use of this marker is reviewed.
 *
 * TODO(H6): the session guard must read `IS_PUBLIC_KEY` (with `Reflector.getAllAndOverride`, route
 * before controller) and let these routes through. Until then it is metadata only.
 */
export const Public = (): CustomDecorator => SetMetadata(IS_PUBLIC_KEY, true);
