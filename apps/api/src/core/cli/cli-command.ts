import type { DynamicModule, INestApplicationContext, NestApplicationOptions } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { serializeError } from '../../common/logging/error-serializer';

/** Options of every command context (see `CommandContexts`). */
const CONTEXT_OPTIONS: Pick<NestApplicationOptions, 'logger' | 'abortOnError'> = {
  logger: false,
  abortOnError: false,
};

/** Exit codes of the commands. */
export const EXIT_CODES = {
  SUCCESS: 0,
  /** Refused or failed: nothing (or not everything) was done; the reason is on stderr. */
  FAILURE: 1,
  /** Unknown or malformed arguments. */
  USAGE: 2,
} as const;

export type ExitCode = (typeof EXIT_CODES)[keyof typeof EXIT_CODES];

/** Where a command writes: `info` to stdout (its result), `error` to stderr (why it failed). */
export interface CommandOutput {
  info(line: string): void;
  error(line: string): void;
}

/** The output of the real process. */
export const processOutput: CommandOutput = {
  info: (line) => {
    process.stdout.write(`${line}\n`);
  },
  error: (line) => {
    process.stderr.write(`${line}\n`);
  },
};

/**
 * One line for an unexpected error, through the logger's error serializer: MongoDB driver messages
 * (which can name hosts or quote values) are replaced, and our own errors never carry values. No
 * stack, no `cause`, no environment value.
 */
export function describeError(error: unknown): string {
  const serialized = serializeError(error);
  return typeof serialized === 'string' ? serialized : `${serialized.type}: ${serialized.message}`;
}

/**
 * Opens Nest application contexts (no HTTP server) for a command and closes them all at the end.
 * The Nest logger is off, so stdout carries only the command's result; errors reach the command,
 * which prints them with `describeError`. `abortOnError: false` makes a failed start reject instead
 * of aborting the process, so the command can still report it and close what it opened.
 *
 * The module is loaded only when a context is opened: loading the module graph starts
 * `AppConfigModule`'s environment validation (`ConfigModule.forRoot` runs on import), which must not
 * happen before the command's own checks (an invalid environment would end the process with an
 * unhandled rejection instead of the command's message). Entry points pass a dynamic `import()`.
 */
export class CommandContexts {
  private readonly opened: INestApplicationContext[] = [];

  constructor(private readonly loadModule: () => Promise<DynamicModule>) {}

  async open(): Promise<INestApplicationContext> {
    const context = await NestFactory.createApplicationContext(await this.loadModule(), CONTEXT_OPTIONS);
    this.opened.push(context);
    return context;
  }

  async closeAll(): Promise<void> {
    for (const context of this.opened.splice(0)) await context.close();
  }
}
