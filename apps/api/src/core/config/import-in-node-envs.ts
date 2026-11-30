import type { DynamicModule, Type } from '@nestjs/common';
import { ConditionalModule } from '@nestjs/config';
import type { NodeEnv } from './env.schema';

/**
 * True when `nodeEnv` is one of `allowed`. Anything else, including a missing or unknown value, is
 * false (deny by default).
 */
export function isNodeEnvIn(nodeEnv: string | undefined, allowed: readonly NodeEnv[]): boolean {
  return allowed.some((env) => env === nodeEnv);
}

/**
 * Imports `module` only when NODE_ENV is one of `allowed`; use it in the `imports` of AppModule.
 *
 * The module graph is fixed before any provider exists, so `AppConfigService` cannot decide it.
 * `ConditionalModule` of `@nestjs/config` waits until `AppConfigModule` has loaded and validated the
 * environment, which leaves the validated NODE_ENV (default included) in `process.env`, and then
 * evaluates the condition once. That is why this lives in the config folder, the only one allowed to
 * read `process.env`. The decision is taken once per process (when AppModule is first loaded).
 */
export function importInNodeEnvs(module: Type<unknown>, allowed: readonly NodeEnv[]): Promise<DynamicModule> {
  return ConditionalModule.registerWhen(module, (env) => isNodeEnvIn(env.NODE_ENV, allowed), { debug: false });
}
