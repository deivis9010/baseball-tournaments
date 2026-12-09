import { jest } from '@jest/globals';
import type { INestApplicationContext } from '@nestjs/common';
import { getConnectionToken, getModelToken } from '@nestjs/mongoose';
import type { Connection, Model } from 'mongoose';
import type { CommandOutput } from '../../src/core/cli/cli-command';
import { CommandContexts } from '../../src/core/cli/cli-command';
import { CliModule } from '../../src/core/cli/cli.module';
import { AuditLog } from '../../src/core/audit-log/schemas/audit-log.schema';
import { PasswordSetupToken } from '../../src/core/auth/schemas/password-setup-token.schema';
import { RefreshToken } from '../../src/core/auth/schemas/refresh-token.schema';
import { Membership } from '../../src/core/organizations/schemas/membership.schema';
import { Organization } from '../../src/core/organizations/schemas/organization.schema';
import { User } from '../../src/core/users/schemas/user.schema';

/** Fake roles: the core commands must work without knowing the league's roles. */
export const FAKE_CLI_ROLES = { roles: ['roleA', 'roleB'], adminRoles: ['roleA'] };

/** What a command printed, line by line, plus everything written to the real stdout and stderr meanwhile. */
export interface CapturedOutput extends CommandOutput {
  readonly lines: { readonly info: string[]; readonly error: string[] };
  /** Every line of the command output and of the process streams, joined, to search for secrets. */
  all(): string;
}

export function captureOutput(): CapturedOutput {
  const lines = { info: [] as string[], error: [] as string[] };
  return {
    lines,
    info: (line) => lines.info.push(line),
    error: (line) => lines.error.push(line),
    all: () => [...lines.info, ...lines.error].join('\n'),
  };
}

/**
 * Runs `work` while recording what reaches the real stdout and stderr (Nest or Mongoose logs, a stray
 * `console`), so a test can check that a secret never leaks there either.
 */
export async function recordProcessStreams<T>(work: () => Promise<T>): Promise<{ result: T; written: string }> {
  const chunks: string[] = [];
  const record = (chunk: unknown): boolean => {
    chunks.push(typeof chunk === 'string' ? chunk : String(chunk));
    return true;
  };
  const stdout = jest.spyOn(process.stdout, 'write').mockImplementation(record);
  const stderr = jest.spyOn(process.stderr, 'write').mockImplementation(record);
  try {
    return { result: await work(), written: chunks.join('') };
  } finally {
    stdout.mockRestore();
    stderr.mockRestore();
  }
}

/** A command context like the entry points build (`CliModule`, no HTTP), on the test database. */
export async function openCliTestContext(): Promise<{
  contexts: CommandContexts;
  context: INestApplicationContext;
  connection: Connection;
  model: <T>(name: string) => Model<T>;
}> {
  const contexts = new CommandContexts(() => Promise.resolve(CliModule.forRoot({ organizationRoles: FAKE_CLI_ROLES })));
  const context = await contexts.open();
  const model = <T>(name: string): Model<T> => context.get<Model<T>>(getModelToken(name), { strict: false });
  // Collections and indexes exist before any transaction writes to them.
  await Promise.all(
    [User.name, Organization.name, Membership.name, AuditLog.name, PasswordSetupToken.name, RefreshToken.name].map(
      (name) => model<unknown>(name).syncIndexes(),
    ),
  );
  return { contexts, context, connection: context.get<Connection>(getConnectionToken(), { strict: false }), model };
}
