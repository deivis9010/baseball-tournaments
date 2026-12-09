import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { CORE_AUDIT_ACTIONS, defineAuditActions } from '../../../../src/core/audit-log/audit-actions';
import type { AuditLogRepository } from '../../../../src/core/audit-log/audit-log.repository';
import {
  assertValidAuditEntry,
  AuditLogService,
  expiresAtFor,
  InvalidAuditEntryError,
} from '../../../../src/core/audit-log/audit-log.service';
import type { AuditLogData, AuditLogEntry, AuditLogRecord } from '../../../../src/core/audit-log/audit-log.types';
import { buildAuditLogEntry } from '../../../builders/audit-log-entry.builder';
import { FAKE_CLOCK_START, FakeClock } from '../../../helpers/fake-clock';

const YEAR_MS = 365 * 86_400_000;
const FAKE_SECRET = 'fake-Secret-Value-123';

type RepositoryPort = Pick<AuditLogRepository, 'create'>;

function fakeRepository(): jest.Mocked<RepositoryPort> {
  return {
    create: jest.fn((data: AuditLogData) => Promise.resolve<AuditLogRecord>({ id: 'fake-id', ...data })),
  };
}

function errorOf(action: () => void): unknown {
  try {
    action();
  } catch (error) {
    return error;
  }
  throw new Error('expected the call to throw');
}

describe('expiresAtFor', () => {
  it.each(Object.values(CORE_AUDIT_ACTIONS).filter((action) => action.startsWith('auth.')))(
    'keeps %s for 365 days',
    (action) => {
      expect(expiresAtFor(action, FAKE_CLOCK_START)).toEqual(new Date(FAKE_CLOCK_START.getTime() + YEAR_MS));
    },
  );

  it.each(Object.values(CORE_AUDIT_ACTIONS).filter((action) => !action.startsWith('auth.')))(
    'keeps %s forever',
    (action) => {
      expect(expiresAtFor(action, FAKE_CLOCK_START)).toBeUndefined();
    },
  );

  it('keeps a domain action forever', () => {
    const { GAME_APPROVED } = defineAuditActions({ GAME_APPROVED: 'game.approved' });

    expect(expiresAtFor(GAME_APPROVED, FAKE_CLOCK_START)).toBeUndefined();
  });
});

describe('assertValidAuditEntry', () => {
  it('accepts a complete entry', () => {
    expect(() => {
      assertValidAuditEntry(buildAuditLogEntry({ reason: 'adminRequest' }));
    }).not.toThrow();
  });

  it('accepts an anonymous entry without ids', () => {
    const entry: AuditLogEntry = {
      action: CORE_AUDIT_ACTIONS.AUTH_LOGIN_FAILED,
      actorType: 'anonymous',
      entityType: 'session',
    };

    expect(() => {
      assertValidAuditEntry(entry);
    }).not.toThrow();
  });

  it('rejects an unknown key without echoing its value', () => {
    const entry = { ...buildAuditLogEntry(), before: { passwordHash: FAKE_SECRET } } as AuditLogEntry;

    const error = errorOf(() => {
      assertValidAuditEntry(entry);
    });

    expect(error).toBeInstanceOf(InvalidAuditEntryError);
    expect(error).toMatchObject({ field: 'unknownKey' });
    expect(String(error)).not.toContain(FAKE_SECRET);
  });

  it.each<[string, Partial<AuditLogEntry>]>([
    ['actorId', { actorId: undefined }],
    ['actorId', { actorId: 'not-an-object-id' }],
    ['organizationId', { organizationId: '123' }],
    ['entityId', { entityId: 'zz5f1c2e8a1b2c3d4e5f6a7b' }],
    ['entityType', { entityType: 'user name' }],
    ['entityType', { entityType: '' }],
    ['changedFields', { changedFields: ['status', 'fake@example.test'] }],
    ['changedFields', { changedFields: ['x'.repeat(65)] }],
    ['changedFields', { changedFields: Array.from({ length: 51 }, (_, index) => `field${String(index)}`) }],
    ['reason', { reason: '' }],
    ['reason', { reason: 'requested by the board' }],
    ['reason', { reason: 'fake@example.test' }],
    ['reason', { reason: 'AdminRequest' }],
    ['reason', { reason: 'x'.repeat(65) }],
    ['requestId', { requestId: 'bad id\nwith newline' }],
  ])('rejects an invalid %s', (field, overrides) => {
    const error = errorOf(() => {
      assertValidAuditEntry(buildAuditLogEntry(overrides));
    });

    expect(error).toMatchObject({ name: 'InvalidAuditEntryError', field });
  });

  it('rejects a malformed action', () => {
    const entry = { ...buildAuditLogEntry(), action: 'Not An Action' } as unknown as AuditLogEntry;

    const error = errorOf(() => {
      assertValidAuditEntry(entry);
    });

    expect(error).toMatchObject({ name: 'InvalidAuditEntryError', field: 'action' });
  });

  it('rejects an unknown actor type', () => {
    const entry = { ...buildAuditLogEntry(), actorType: 'robot' } as unknown as AuditLogEntry;

    const error = errorOf(() => {
      assertValidAuditEntry(entry);
    });

    expect(error).toMatchObject({ name: 'InvalidAuditEntryError', field: 'actorType' });
  });

  it.each(['adminRequest', 'seed', 'passwordResetByAdmin', `r${'x'.repeat(63)}`])(
    'accepts the reason code %s',
    (reason) => {
      expect(() => {
        assertValidAuditEntry(buildAuditLogEntry({ reason }));
      }).not.toThrow();
    },
  );

  it.each(['auth.custom', 'user.renamed', 'organization.archived', 'membership.moved'])(
    'rejects %s cast as a domain action because it uses a core namespace',
    (action) => {
      const entry = { ...buildAuditLogEntry(), action } as unknown as AuditLogEntry;

      const error = errorOf(() => {
        assertValidAuditEntry(entry);
      });

      expect(error).toMatchObject({ name: 'InvalidAuditEntryError', field: 'action' });
    },
  );

  it('accepts a domain action outside the core namespaces', () => {
    const { GAME_APPROVED } = defineAuditActions({ GAME_APPROVED: 'game.approved' });

    expect(() => {
      assertValidAuditEntry(buildAuditLogEntry({ action: GAME_APPROVED }));
    }).not.toThrow();
  });
});

describe('AuditLogService.record', () => {
  let repository: jest.Mocked<RepositoryPort>;
  let clock: FakeClock;
  let service: AuditLogService;

  beforeEach(() => {
    repository = fakeRepository();
    clock = new FakeClock();
    service = new AuditLogService(repository as unknown as AuditLogRepository, clock);
  });

  it('stores a business entry with the clock time and no expiry', async () => {
    const entry = buildAuditLogEntry();

    await service.record(entry);

    expect(repository.create).toHaveBeenCalledWith({ ...entry, at: FAKE_CLOCK_START }, undefined);
  });

  it('stores an auth entry with an expiry 365 days after the clock time', async () => {
    clock.advanceMs(1_000);

    const record = await service.record(buildAuditLogEntry({ action: CORE_AUDIT_ACTIONS.AUTH_LOGOUT }));

    expect(record.at).toEqual(clock.now());
    expect(record.expiresAt).toEqual(new Date(clock.now().getTime() + YEAR_MS));
  });

  it('passes the session to the repository', async () => {
    const session = { id: 'fake-session' } as unknown as Parameters<AuditLogService['record']>[1];

    await service.record(buildAuditLogEntry(), session);

    expect(repository.create).toHaveBeenCalledWith(expect.anything(), session);
  });

  it('copies changedFields, so a later change by the caller does not reach the stored entry', async () => {
    const changedFields = ['status'];

    await service.record(buildAuditLogEntry({ changedFields }));
    changedFields.push('passwordHash');

    expect(repository.create.mock.calls[0]?.[0].changedFields).toEqual(['status']);
  });

  it('leaves out the optional keys that are undefined', async () => {
    await service.record({
      action: CORE_AUDIT_ACTIONS.AUTH_LOGIN_FAILED,
      actorType: 'anonymous',
      entityType: 'session',
    });

    expect(Object.keys(repository.create.mock.calls[0]?.[0] ?? {}).sort()).toEqual([
      'action',
      'actorType',
      'at',
      'entityType',
      'expiresAt',
    ]);
  });

  it('does not write an invalid entry', async () => {
    await expect(service.record(buildAuditLogEntry({ changedFields: ['a b'] }))).rejects.toThrow(
      InvalidAuditEntryError,
    );
    expect(repository.create).not.toHaveBeenCalled();
  });
});
