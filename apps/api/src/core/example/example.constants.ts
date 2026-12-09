import type { NodeEnv } from '../config/env.schema';

/**
 * Route of the resource, under the global prefix: `/api/organizations/:organizationId/examples`.
 * The organization comes from the path (the access policy guard checks the membership).
 */
export const EXAMPLE_ROUTE = 'organizations/:organizationId/examples';

/**
 * Environments where the reference module is served. An allow-list (deny by default): any other
 * environment, `production` included and any added later, never exposes it.
 */
export const EXAMPLE_MODULE_NODE_ENVS = ['development', 'test'] as const satisfies readonly NodeEnv[];
