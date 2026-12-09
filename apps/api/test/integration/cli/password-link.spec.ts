import { afterAll, beforeAll, beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { Model } from 'mongoose';
import { CORE_AUDIT_ACTIONS } from '../../../src/core/audit-log/audit-actions';
import { AuditLog } from '../../../src/core/audit-log/schemas/audit-log.schema';
import { hashPasswordSetupToken } from '../../../src/core/auth/password-setup.service';
import { PasswordSetupToken } from '../../../src/core/auth/schemas/password-setup-token.schema';
import type { CommandContexts } from '../../../src/core/cli/cli-command';
import { NO_ACTIVE_ACCOUNT_MESSAGE, runPasswordLink } from '../../../src/core/cli/password-link.command';
import { PasswordLinkService } from '../../../src/core/cli/password-link.service';
import { User } from '../../../src/core/users/schemas/user.schema';
import { UsersRepository } from '../../../src/core/users/users.repository';
import type { UserRecord } from '../../../src/core/users/users.types';
import { buildUserInput } from '../../builders/user.builder';
import { captureOutput, openCliTestContext } from '../../helpers/cli-fixtures';

const TOKEN_LINE = /^token: ([A-Za-z0-9_-]{43})$/;
const EXPIRY_LINE = /^expiresAt: (\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z)$/;
const DAY_MS = 24 * 60 * 60 * 1_000;

/** The test environment (`set-test-env.ts`) with optional changes. */
function commandEnv(overrides: Record<string, string | undefined> = {}): Record<string, unknown> {
  return { ...process.env, ...overrides };
}

describe('password-link command (integration)', () => {
  let contexts: CommandContexts;
  let service: PasswordLinkService;
  let users: UsersRepository;
  let userModel: Model<User>;
  let tokenModel: Model<PasswordSetupToken>;
  let auditLogModel: Model<AuditLog>;
  let dropDatabase: () => Promise<void>;

  beforeAll(async () => {
    const opened = await openCliTestContext();
    contexts = opened.contexts;
    service = opened.context.get(PasswordLinkService);
    users = opened.context.get(UsersRepository, { strict: false });
    userModel = opened.model<User>(User.name);
    tokenModel = opened.model<PasswordSetupToken>(PasswordSetupToken.name);
    auditLogModel = opened.model<AuditLog>(AuditLog.name);
    dropDatabase = () => opened.connection.dropDatabase();
  });

  beforeEach(async () => {
    await Promise.all([userModel.deleteMany({}), tokenModel.deleteMany({}), auditLogModel.deleteMany({})]);
  });

  afterAll(async () => {
    await dropDatabase();
    await contexts.closeAll();
  });

  const connect = jest.fn(() => Promise.resolve(service));
  const createAccount = (): Promise<UserRecord> => users.create({ ...buildUserInput(), platformRoles: ['superAdmin'] });

  it('prints only the token and its expiry, and stores only the hash of the token', async () => {
    const account = await createAccount();
    const output = captureOutput();
    const before = Date.now();

    const exitCode = await runPasswordLink({ env: commandEnv(), argv: ['--email', account.email], output, connect });

    expect(exitCode).toBe(0);
    expect(output.lines.error).toEqual([]);
    expect(output.lines.info).toHaveLength(2);
    const [tokenLine = '', expiryLine = ''] = output.lines.info;
    const token = TOKEN_LINE.exec(tokenLine)?.[1] ?? '';
    const expiresAt = new Date(EXPIRY_LINE.exec(expiryLine)?.[1] ?? 0);
    expect(token).toHaveLength(43);
    expect(expiresAt.getTime()).toBeGreaterThanOrEqual(before + DAY_MS);
    const stored = await tokenModel.find().lean().exec();
    expect(stored).toEqual([
      expect.objectContaining({ tokenHash: hashPasswordSetupToken(token), purpose: 'reset', expiresAt }),
    ]);
  });

  it('finds the account by its normalized email', async () => {
    const account = await createAccount();

    const exitCode = await runPasswordLink({
      env: commandEnv(),
      argv: [`--email=  ${account.email.toUpperCase()} `],
      output: captureOutput(),
      connect,
    });

    expect(exitCode).toBe(0);
  });

  it('audits the link with the system as actor and never the token', async () => {
    const account = await createAccount();
    const output = captureOutput();

    await runPasswordLink({ env: commandEnv(), argv: ['--email', account.email], output, connect });

    const entries = await auditLogModel.find().lean().exec();
    expect(entries).toEqual([
      expect.objectContaining({
        action: CORE_AUDIT_ACTIONS.USER_PASSWORD_SETUP_LINK_CREATED,
        actorType: 'system',
        reason: 'reset',
      }),
    ]);
    expect(String(entries[0]?.entityId)).toBe(account.id);
    const token = TOKEN_LINE.exec(output.lines.info[0] ?? '')?.[1] ?? 'missing';
    expect(JSON.stringify(entries)).not.toContain(token);
  });

  it('makes the earlier unused link stop working', async () => {
    const account = await createAccount();
    await runPasswordLink({ env: commandEnv(), argv: ['--email', account.email], output: captureOutput(), connect });

    await runPasswordLink({ env: commandEnv(), argv: ['--email', account.email], output: captureOutput(), connect });

    expect(await tokenModel.countDocuments().exec()).toBe(1);
  });

  it.each([
    ['an unknown email', async (): Promise<string> => Promise.resolve('nobody@example.test')],
    [
      'an inactive account',
      async (): Promise<string> => {
        const account = await createAccount();
        await users.setStatus(account.id, 'inactive');
        return account.email;
      },
    ],
  ])('answers the same generic failure to %s and makes no link', async (_case, emailOf) => {
    const email = await emailOf();
    const output = captureOutput();

    const exitCode = await runPasswordLink({ env: commandEnv(), argv: ['--email', email], output, connect });

    expect(exitCode).toBe(1);
    expect(output.lines.info).toEqual([]);
    expect(output.lines.error).toEqual([NO_ACTIVE_ACCOUNT_MESSAGE]);
    expect(await tokenModel.countDocuments().exec()).toBe(0);
  });

  it.each([[[]], [['--email']], [['--email', '  ']], [['--email', 'a@example.test', 'extra']]])(
    'answers a usage error to the arguments %j',
    async (argv) => {
      const output = captureOutput();

      const exitCode = await runPasswordLink({ env: commandEnv(), argv, output, connect });

      expect(exitCode).toBe(2);
      expect(output.lines.error.join('\n')).toContain('Usage:');
    },
  );

  describe('production guard', () => {
    it.each([
      ['no key', {}, []],
      ['only the flag', {}, ['--allow-production']],
      ['only the variable', { CLI_ALLOW_PRODUCTION: 'true' }, []],
    ])('refuses production with %s, before connecting and without a link', async (_case, extraEnv, extraArgv) => {
      const account = await createAccount();
      connect.mockClear();
      const output = captureOutput();

      const exitCode = await runPasswordLink({
        env: commandEnv({ NODE_ENV: 'production', ...extraEnv }),
        argv: ['--email', account.email, ...extraArgv],
        output,
        connect,
      });

      expect(exitCode).toBe(1);
      expect(connect).not.toHaveBeenCalled();
      expect(output.lines.info).toEqual([]);
      expect(await tokenModel.countDocuments().exec()).toBe(0);
    });

    it('makes the link in production with both the flag and the variable', async () => {
      const account = await createAccount();

      const exitCode = await runPasswordLink({
        env: commandEnv({ NODE_ENV: 'production', CLI_ALLOW_PRODUCTION: 'true' }),
        argv: ['--email', account.email, '--allow-production'],
        output: captureOutput(),
        connect,
      });

      expect(exitCode).toBe(0);
      expect(await tokenModel.countDocuments().exec()).toBe(1);
    });
  });

  it('rejects an invalid guard variable before connecting', async () => {
    connect.mockClear();
    const output = captureOutput();

    const exitCode = await runPasswordLink({
      env: commandEnv({ CLI_ALLOW_PRODUCTION: 'yes' }),
      argv: ['--email', 'nobody@example.test'],
      output,
      connect,
    });

    expect(exitCode).toBe(1);
    expect(connect).not.toHaveBeenCalled();
    expect(output.all()).toContain('CLI_ALLOW_PRODUCTION (isBoolean)');
  });

  it('reports a failure as one line, without throwing', async () => {
    const output = captureOutput();

    const exitCode = await runPasswordLink({
      env: commandEnv(),
      argv: ['--email', 'nobody@example.test'],
      output,
      connect: () => Promise.reject(new Error('fake connection failure')),
    });

    expect(exitCode).toBe(1);
    expect(output.lines.error).toEqual(['Password link failed: Error: fake connection failure']);
  });
});
