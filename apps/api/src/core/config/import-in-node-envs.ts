import type { DynamicModule, Type } from '@nestjs/common';
import { ConditionalModule } from '@nestjs/config';
import type { NodeEnv } from './env.schema';
import { validateEnv } from './validate-env';

/**
 * True when `nodeEnv` is one of `allowed`; any other value is false (deny by default). A pure check:
 * it does not validate the value (`importInNodeEnvs` passes it the validated NODE_ENV).
 */
export function isNodeEnvIn(nodeEnv: string | undefined, allowed: readonly NodeEnv[]): boolean {
  return allowed.some((env) => env === nodeEnv);
}

/**
 * Imports `module` only when NODE_ENV is one of `allowed`; use it in the `imports` of AppModule.
 *
 * The module graph is fixed before any provider exists, so `AppConfigService` cannot decide it.
 * `ConditionalModule` of `@nestjs/config` waits until `AppConfigModule` has loaded the environment
 * (real variables, plus the env file in development) into `process.env` and validated it, and then
 * calls the condition once with the raw `process.env`. The condition runs `validateEnv` on it again
 * and decides on the validated NODE_ENV, so it always sees the same value as
 * `AppConfigService.nodeEnv`, never a raw string. An invalid environment never reaches it:
 * `AppConfigModule` fails first. This lives in the config folder, the only one allowed to read
 * `process.env`. The decision is taken once per process (when AppModule is first loaded).
 */
export function importInNodeEnvs(module: Type<unknown>, allowed: readonly NodeEnv[]): Promise<DynamicModule> {
  return ConditionalModule.registerWhen(module, (env) => isNodeEnvIn(validateEnv(env).NODE_ENV, allowed), {
    debug: false,
  });
}
