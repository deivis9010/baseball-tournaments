import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { getConnectionToken, getModelToken } from '@nestjs/mongoose';
import { Test, type TestingModule } from '@nestjs/testing';
import { type Connection, type Model, Types } from 'mongoose';
import { DuplicateKeyError } from '../../../src/common/database/duplicate-key-error';
import { Clock } from '../../../src/common/time/clock';
import { ClockModule } from '../../../src/common/time/clock.module';
import type { AuditContext } from '../../../src/core/audit-log/audit-actor';
import { AuditLog } from '../../../src/core/audit-log/schemas/audit-log.schema';
import { AppConfigModule } from '../../../src/core/config/config.module';
import { DatabaseModule } from '../../../src/core/database/database.module';
import { MembershipsRepository } from '../../../src/core/organizations/memberships.repository';
import { OrganizationRoles } from '../../../src/core/organizations/organization-roles';
import { OrganizationsModule } from '../../../src/core/organizations/organizations.module';
import { OrganizationsRepository } from '../../../src/core/organizations/organizations.repository';
import { OrganizationsService } from '../../../src/core/organizations/organizations.service';
import type { CreateMembershipInput } from '../../../src/core/organizations/organizations.types';
import { Membership } from '../../../src/core/organizations/schemas/membership.schema';
import { Organization } from '../../../src/core/organizations/schemas/organization.schema';
import { User, type UserStored } from '../../../src/core/users/schemas/user.schema';
import { UsersRepository } from '../../../src/core/users/users.repository';
import { FAKE_ACTOR_ID } from '../../builders/audit-log-entry.builder';
import { buildMembershipInput, buildOrganizationInput } from '../../builders/organization.builder';
import { buildUserInput } from '../../builders/user.builder';
import { FakeClock } from '../../helpers/fake-clock';

/** Fake roles: the core must work without knowing the league's roles. */
const FAKE_ROLES = { roles: ['roleA', 'roleB'], adminRoles: ['roleA'], delegableRoles: ['roleB'] } as const;
const MISSING_ID = new Types.ObjectId().toHexString();
const USER_CONTEXT: AuditContext = { actor: { type: 'user', id: FAKE_ACTOR_ID }, requestId: 'fake-request-0001' };
const SYSTEM_CONTEXT: AuditContext = { actor: { type: 'system' } };
const TEAM_SCOPE = { type: 'team', id: '665f1c2e8a1b2c3d4e5f6a70' } as const;

async function errorOf(promise: Promise<unknown>): Promise<unknown> {
  return promise.then(
    () => {
      throw new Error('expected the operation to fail');
    },
    (error: unknown) => error,
  );
}

describe('Organizations and memberships (integration)', () => {
  let moduleRef: TestingModule;
  let connection: Connection;
  let organizationModel: Model<Organization>;
  let membershipModel: Model<Membership>;
  let auditLogModel: Model<AuditLog>;
  let service: OrganizationsService;
  let memberships: MembershipsRepository;
  let users: UsersRepository;
  let userModel: Model<User>;

  beforeAll(async () => {
    moduleRef = await Test.createTestingModule({
      imports: [
        AppConfigModule,
        ClockModule,
        DatabaseModule,
        OrganizationsModule.forRoot({
          roles: [...FAKE_ROLES.roles],
          adminRoles: [...FAKE_ROLES.adminRoles],
          delegableRoles: [...FAKE_ROLES.delegableRoles],
        }),
      ],
    })
      .overrideProvider(Clock)
      .useValue(new FakeClock())
      .compile();
    connection = moduleRef.get<Connection>(getConnectionToken());
    organizationModel = moduleRef.get<Model<Organization>>(getModelToken(Organization.name));
    membershipModel = moduleRef.get<Model<Membership>>(getModelToken(Membership.name));
    auditLogModel = moduleRef.get<Model<AuditLog>>(getModelToken(AuditLog.name));
    service = moduleRef.get(OrganizationsService);
    memberships = moduleRef.get(MembershipsRepository);
    users = moduleRef.get(UsersRepository);
    // Collections and indexes exist before any transaction writes to them.
    await Promise.all([organizationModel.syncIndexes(), membershipModel.syncIndexes(), auditLogModel.syncIndexes()]);
    userModel = moduleRef.get<Model<User>>(getModelToken(User.name));
    await userModel.syncIndexes();
  });

  beforeEach(async () => {
    await Promise.all([
      organizationModel.deleteMany({}),
      membershipModel.deleteMany({}),
      auditLogModel.collection.deleteMany({}),
    ]);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  afterAll(async () => {
    await connection.dropDatabase();
    await moduleRef.close();
  });

  async function createUserId(): Promise<string> {
    return (await users.create(buildUserInput())).id;
  }

  async function createOrganizationId(): Promise<string> {
    return (await service.createOrganization(buildOrganizationInput(), SYSTEM_CONTEXT)).id;
  }

  /** The internal revision of an account, read from the stored document. */
  async function revisionOf(userId: string): Promise<number | undefined> {
    const stored = await userModel.findById(userId).lean<UserStored>().exec();
    return stored?.revision;
  }

  /** Holds the next `users.findById` right after it read, until `release`; later calls run freely. */
  function gateNextUserRead(): { readonly reached: Promise<void>; readonly release: () => void } {
    const original = users.findById.bind(users);
    let reached = (): void => undefined;
    let release = (): void => undefined;
    const reachedPromise = new Promise<void>((resolve) => {
      reached = resolve;
    });
    const released = new Promise<void>((resolve) => {
      release = resolve;
    });
    jest.spyOn(users, 'findById').mockImplementationOnce(async (id, session) => {
      const found = await original(id, session);
      reached();
      await released;
      return found;
    });
    return { reached: reachedPromise, release };
  }

  function auditActions(): Promise<string[]> {
    return auditLogModel
      .find()
      .sort({ _id: 1 })
      .lean()
      .exec()
      .then((entries) => entries.map((entry) => entry.action));
  }

  describe('indexes', () => {
    it('has a unique index on the organization slug', async () => {
      const indexes = await organizationModel.listIndexes();

      expect(indexes).toEqual(expect.arrayContaining([expect.objectContaining({ key: { slug: 1 }, unique: true })]));
    });

    it('has the unique membership index and the user and organization indexes', async () => {
      const indexes = await membershipModel.listIndexes();

      expect(indexes).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            key: { userId: 1, organizationId: 1, role: 1, 'scope.type': 1, 'scope.id': 1 },
            unique: true,
          }),
          expect.objectContaining({ key: { userId: 1 } }),
          expect.objectContaining({ key: { organizationId: 1 } }),
        ]),
      );
    });

    it('makes two memberships without scope with the same user, organization and role collide', async () => {
      const data = { userId: MISSING_ID, organizationId: MISSING_ID, role: 'roleA' };
      await memberships.create(data);

      const error = await errorOf(memberships.create(data));

      expect(error).toBeInstanceOf(DuplicateKeyError);
      expect(await membershipModel.countDocuments().exec()).toBe(1);
    });

    it('makes two memberships with the same scope collide', async () => {
      const data = { userId: MISSING_ID, organizationId: MISSING_ID, role: 'roleB', scope: TEAM_SCOPE };
      await memberships.create(data);

      const error = await errorOf(memberships.create({ ...data, scope: { ...TEAM_SCOPE } }));

      expect(error).toBeInstanceOf(DuplicateKeyError);
    });

    it('allows the same role with another scope and without scope', async () => {
      const data = { userId: MISSING_ID, organizationId: MISSING_ID, role: 'roleB' };
      await memberships.create({ ...data, scope: TEAM_SCOPE });

      await memberships.create({ ...data, scope: { type: 'team', id: '665f1c2e8a1b2c3d4e5f6a71' } });
      await memberships.create(data);

      expect(await membershipModel.countDocuments().exec()).toBe(3);
    });

    it('stores no scope key for a membership without scope', async () => {
      const created = await memberships.create({ userId: MISSING_ID, organizationId: MISSING_ID, role: 'roleA' });

      const stored = await membershipModel.findById(created.id).lean().exec();
      expect(stored).not.toHaveProperty('scope');
      expect(created).not.toHaveProperty('scope');
    });

    it('rejects a malformed scope type with a ValidationError', async () => {
      const data = {
        userId: MISSING_ID,
        organizationId: MISSING_ID,
        role: 'roleA',
        scope: { type: 'Team X', id: '1' },
      };

      const error = await errorOf(memberships.create(data));

      expect(error).toMatchObject({ name: 'ValidationError' });
    });
  });

  describe('organizations', () => {
    it('creates an active organization with the slug trimmed and lowercase, and audits it', async () => {
      const created = await service.createOrganization(
        buildOrganizationInput({ name: '  Fake League  ', slug: ' Fake-League-X ' }),
        USER_CONTEXT,
      );

      const entries = await auditLogModel.find().lean().exec();
      expect(created).toMatchObject({ name: 'Fake League', slug: 'fake-league-x', status: 'active' });
      expect(Object.getPrototypeOf(created)).toBe(Object.prototype);
      expect(entries).toHaveLength(1);
      expect(entries[0]).toMatchObject({
        action: 'organization.created',
        actorType: 'user',
        entityType: 'organization',
        changedFields: ['name', 'slug', 'status'],
        requestId: 'fake-request-0001',
      });
      expect(entries[0]?.actorId?.toHexString()).toBe(FAKE_ACTOR_ID);
      expect(entries[0]?.entityId?.toHexString()).toBe(created.id);
      expect(entries[0]?.organizationId?.toHexString()).toBe(created.id);
    });

    it('answers 409 ORGANIZATION_SLUG_TAKEN for a duplicate slug and records nothing for it', async () => {
      await service.createOrganization(buildOrganizationInput({ slug: 'taken-slug' }), SYSTEM_CONTEXT);

      const error = await errorOf(
        service.createOrganization(buildOrganizationInput({ slug: 'TAKEN-SLUG' }), SYSTEM_CONTEXT),
      );

      expect(error).toMatchObject({ code: 'ORGANIZATION_SLUG_TAKEN', status: 409 });
      expect(await auditActions()).toEqual(['organization.created']);
    });

    it.each(['a', 'fake--league', '-fake', 'fake league', 'x'.repeat(61)])(
      'rejects the slug %j with a ValidationError',
      async (slug) => {
        const error = await errorOf(service.createOrganization(buildOrganizationInput({ slug }), SYSTEM_CONTEXT));

        expect(error).toMatchObject({ name: 'ValidationError' });
        expect(await organizationModel.countDocuments().exec()).toBe(0);
      },
    );

    it('rejects a name longer than 120 characters', async () => {
      const error = await errorOf(
        service.createOrganization(buildOrganizationInput({ name: 'x'.repeat(121) }), SYSTEM_CONTEXT),
      );

      expect(error).toMatchObject({ name: 'ValidationError', errors: { name: { kind: 'maxLength' } } });
    });

    it('counts the name in code points: 120 emoji (240 UTF-16 units) are stored, 121 are rejected', async () => {
      const created = await service.createOrganization(
        buildOrganizationInput({ name: '\u{1F600}'.repeat(120) }),
        SYSTEM_CONTEXT,
      );

      expect(created.name).toBe('\u{1F600}'.repeat(120));

      const error = await errorOf(
        service.createOrganization(buildOrganizationInput({ name: '\u{1F600}'.repeat(121) }), SYSTEM_CONTEXT),
      );

      expect(error).toMatchObject({ name: 'ValidationError', errors: { name: { kind: 'maxLength' } } });
    });

    it('finds an organization by id and by slug in any case', async () => {
      const created = await service.createOrganization(buildOrganizationInput({ slug: 'find-me' }), SYSTEM_CONTEXT);

      expect(await service.findById(created.id)).toEqual(created);
      expect(await service.findBySlug(' FIND-ME ')).toEqual(created);
    });

    it('answers 404 ORGANIZATION_NOT_FOUND for a missing id or slug', async () => {
      expect(await errorOf(service.findById(MISSING_ID))).toMatchObject({
        code: 'ORGANIZATION_NOT_FOUND',
        status: 404,
      });
      expect(await errorOf(service.findBySlug('missing'))).toMatchObject({ code: 'ORGANIZATION_NOT_FOUND' });
    });
  });

  describe('organization updates', () => {
    it('sets only the given field in the repository and returns a plain record with a newer updatedAt', async () => {
      const created = await service.createOrganization(
        buildOrganizationInput({ name: 'Fake League Norte', slug: 'fake-league-norte' }),
        SYSTEM_CONTEXT,
      );

      const updated = await moduleRef.get(OrganizationsRepository).update(created.id, { name: 'Fake League Sur' });

      expect(updated).toMatchObject({ id: created.id, name: 'Fake League Sur', slug: 'fake-league-norte' });
      expect(Object.getPrototypeOf(updated)).toBe(Object.prototype);
      expect(updated?.updatedAt.getTime()).toBeGreaterThanOrEqual(created.updatedAt.getTime());
    });

    it('returns null from the repository for a missing id', async () => {
      expect(await moduleRef.get(OrganizationsRepository).update(MISSING_ID, { name: 'Fake League Sur' })).toBeNull();
    });

    it('runs the schema validators on update', async () => {
      const created = await createOrganizationId();

      const error = await errorOf(moduleRef.get(OrganizationsRepository).update(created, { slug: 'fake--league' }));

      expect(error).toMatchObject({ name: 'ValidationError' });
    });

    it('reports a slug of another organization as DuplicateKeyError from the repository', async () => {
      await service.createOrganization(buildOrganizationInput({ slug: 'taken-slug' }), SYSTEM_CONTEXT);
      const other = await createOrganizationId();

      const error = await errorOf(moduleRef.get(OrganizationsRepository).update(other, { slug: 'taken-slug' }));

      expect(error).toBeInstanceOf(DuplicateKeyError);
    });

    it('renames through the service and records one organization.updated entry with field names only', async () => {
      const id = await createOrganizationId();

      const updated = await service.updateOrganization(
        id,
        { name: 'Fake League Sur', slug: 'fake-league-sur' },
        USER_CONTEXT,
      );

      expect(updated).toMatchObject({ id, name: 'Fake League Sur', slug: 'fake-league-sur' });
      const entry = await auditLogModel.findOne({ action: 'organization.updated' }).lean().exec();
      expect(entry).toMatchObject({ entityType: 'organization', changedFields: ['name', 'slug'] });
      expect(JSON.stringify(entry)).not.toContain('Fake League Sur');
      expect(await auditActions()).toEqual(['organization.created', 'organization.updated']);
    });

    it('answers 409 ORGANIZATION_SLUG_TAKEN through the service and keeps the organization as it was', async () => {
      await service.createOrganization(buildOrganizationInput({ slug: 'taken-slug' }), SYSTEM_CONTEXT);
      const other = await service.createOrganization(buildOrganizationInput(), SYSTEM_CONTEXT);

      const error = await errorOf(service.updateOrganization(other.id, { slug: 'taken-slug' }, SYSTEM_CONTEXT));

      expect(error).toMatchObject({ code: 'ORGANIZATION_SLUG_TAKEN', status: 409 });
      expect(await service.findById(other.id)).toEqual(other);
      expect(await auditActions()).toEqual(['organization.created', 'organization.created']);
    });

    it('treats its own slug as no change: nothing written, nothing audited', async () => {
      const created = await service.createOrganization(buildOrganizationInput(), SYSTEM_CONTEXT);

      const result = await service.updateOrganization(created.id, { slug: created.slug }, SYSTEM_CONTEXT);

      expect(result).toEqual(created);
      expect(await auditActions()).toEqual(['organization.created']);
    });
  });

  describe('roles registry', () => {
    it('exposes the registered roles and admin roles', () => {
      const roles = moduleRef.get(OrganizationRoles);

      expect(roles.isValidRole('roleB')).toBe(true);
      expect(roles.isAdminRole('roleA')).toBe(true);
      expect(roles.isAdminRole('roleB')).toBe(false);
      expect(roles.isDelegableRole('roleB')).toBe(true);
      expect(roles.isDelegableRole('roleA')).toBe(false);
    });
  });

  describe('memberships', () => {
    it('adds a membership and audits it with the actor', async () => {
      const [organizationId, userId] = await Promise.all([createOrganizationId(), createUserId()]);

      const created = await service.addMembership(
        organizationId,
        buildMembershipInput(userId, { role: 'roleB', scope: TEAM_SCOPE }),
        USER_CONTEXT,
      );

      const entry = await auditLogModel.findOne({ action: 'membership.created' }).lean().exec();
      expect(Object.keys(created).sort()).toEqual(['createdAt', 'id', 'organizationId', 'role', 'scope', 'userId']);
      expect(created).toMatchObject({ userId, organizationId, role: 'roleB', scope: TEAM_SCOPE });
      expect(created.createdAt).toBeInstanceOf(Date);
      expect(entry).toMatchObject({
        actorType: 'user',
        entityType: 'membership',
        changedFields: ['userId', 'role', 'scope'],
      });
      expect(entry?.entityId?.toHexString()).toBe(created.id);
      expect(entry?.organizationId?.toHexString()).toBe(organizationId);
    });

    it.each(['board', 'roleC', 'ROLEA'])(
      'answers 400 VALIDATION_FAILED on role for the unregistered role %j',
      async (role) => {
        const [organizationId, userId] = await Promise.all([createOrganizationId(), createUserId()]);

        const error = await errorOf(
          service.addMembership(organizationId, buildMembershipInput(userId, { role }), SYSTEM_CONTEXT),
        );

        expect(error).toMatchObject({
          code: 'VALIDATION_FAILED',
          status: 400,
          details: { fields: [{ field: 'role', constraints: ['isOrganizationRole'] }] },
        });
        expect(await membershipModel.countDocuments().exec()).toBe(0);
      },
    );

    it('checks the role before the organization, so an unregistered role on a missing organization is a 400', async () => {
      const error = await errorOf(
        service.addMembership(MISSING_ID, buildMembershipInput(MISSING_ID, { role: 'roleC' }), SYSTEM_CONTEXT),
      );

      expect(error).toMatchObject({ code: 'VALIDATION_FAILED', status: 400 });
    });

    it.each([
      ['a type without an id', { type: 'team' }],
      ['an id without a type', { id: '665f1c2e8a1b2c3d4e5f6a70' }],
    ])('rejects a scope with %s and stores neither the membership nor its audit entry', async (_label, scope) => {
      const [organizationId, userId] = await Promise.all([createOrganizationId(), createUserId()]);
      const input = { ...buildMembershipInput(userId), scope } as unknown as CreateMembershipInput;

      const error = await errorOf(service.addMembership(organizationId, input, SYSTEM_CONTEXT));

      expect(error).toMatchObject({ name: 'ValidationError' });
      expect(await membershipModel.countDocuments().exec()).toBe(0);
      expect(await auditActions()).toEqual(['organization.created']);
    });

    it('rejects an extra key inside scope and stores neither the membership nor its audit entry', async () => {
      const [organizationId, userId] = await Promise.all([createOrganizationId(), createUserId()]);
      const scope = { ...TEAM_SCOPE, extra: 'fake' };
      const input = { ...buildMembershipInput(userId), scope } as unknown as CreateMembershipInput;

      const error = await errorOf(service.addMembership(organizationId, input, SYSTEM_CONTEXT));

      // Mongoose wraps the subdocument's strict error in a cast error on `scope` (the filter answers 400).
      expect(error).toMatchObject({ name: 'ValidationError', errors: { scope: { name: 'CastError' } } });
      expect(await membershipModel.countDocuments().exec()).toBe(0);
      expect(await auditActions()).toEqual(['organization.created']);
    });

    // TODO(organization status): organizations cannot change status through the API yet; once they can,
    // addMembership must reject an inactive organization. The session guard already ignores such memberships
    // (`findActiveMembershipsOfUser`, below).
    it.todo('rejects a membership in an inactive organization');

    it('answers 409 USER_INACTIVE for an inactive account and writes nothing, not even an audit entry', async () => {
      const [organizationId, userId] = await Promise.all([createOrganizationId(), createUserId()]);
      await users.setStatus(userId, 'inactive');
      const revision = await revisionOf(userId);

      const error = await errorOf(service.addMembership(organizationId, buildMembershipInput(userId), SYSTEM_CONTEXT));

      expect(error).toMatchObject({ code: 'USER_INACTIVE', status: 409 });
      expect(await membershipModel.countDocuments().exec()).toBe(0);
      expect(await auditActions()).toEqual(['organization.created']);
      expect(await revisionOf(userId)).toBe(revision);
    });

    it('checks the status before duplicates, so an inactive account holding the role is a 409 USER_INACTIVE', async () => {
      const [organizationId, userId] = await Promise.all([createOrganizationId(), createUserId()]);
      await service.addMembership(organizationId, buildMembershipInput(userId), SYSTEM_CONTEXT);
      await users.setStatus(userId, 'inactive');

      const error = await errorOf(service.addMembership(organizationId, buildMembershipInput(userId), SYSTEM_CONTEXT));

      expect(error).toMatchObject({ code: 'USER_INACTIVE', status: 409 });
    });

    it('checks the role before the status, so an unregistered role for an inactive account is a 400', async () => {
      const [organizationId, userId] = await Promise.all([createOrganizationId(), createUserId()]);
      await users.setStatus(userId, 'inactive');

      const error = await errorOf(
        service.addMembership(organizationId, buildMembershipInput(userId, { role: 'roleC' }), SYSTEM_CONTEXT),
      );

      expect(error).toMatchObject({ code: 'VALIDATION_FAILED', status: 400 });
    });

    it('checks the organization before the status, so an inactive account in a missing organization is a 404', async () => {
      const userId = await createUserId();
      await users.setStatus(userId, 'inactive');

      const error = await errorOf(service.addMembership(MISSING_ID, buildMembershipInput(userId), SYSTEM_CONTEXT));

      expect(error).toMatchObject({ code: 'ORGANIZATION_NOT_FOUND', status: 404 });
    });

    it('claims the active account when adding a membership and keeps the revision out of the record', async () => {
      const [organizationId, userId] = await Promise.all([createOrganizationId(), createUserId()]);
      const before = await revisionOf(userId);

      const created = await service.addMembership(organizationId, buildMembershipInput(userId), SYSTEM_CONTEXT);

      expect(await revisionOf(userId)).toBe((before ?? 0) + 1);
      expect(Object.keys(created)).not.toContain('revision');
      expect(Object.keys((await users.findById(userId)) ?? {})).not.toContain('revision');
    });

    it('refuses the membership when a deactivation commits after the assignment read the account active', async () => {
      const [organizationId, userId] = await Promise.all([createOrganizationId(), createUserId()]);
      const gate = gateNextUserRead();

      const adding = errorOf(service.addMembership(organizationId, buildMembershipInput(userId), SYSTEM_CONTEXT));
      await gate.reached;
      await users.setStatus(userId, 'inactive');
      gate.release();

      expect(await adding).toMatchObject({ code: 'USER_INACTIVE', status: 409 });
      expect(await membershipModel.countDocuments().exec()).toBe(0);
      expect(await auditActions()).toEqual(['organization.created']);
    });

    it('answers 409 MEMBERSHIP_EXISTS for a duplicate membership with the same scope', async () => {
      const [organizationId, userId] = await Promise.all([createOrganizationId(), createUserId()]);
      const input = buildMembershipInput(userId, { role: 'roleB', scope: TEAM_SCOPE });
      await service.addMembership(organizationId, input, SYSTEM_CONTEXT);

      const error = await errorOf(service.addMembership(organizationId, input, SYSTEM_CONTEXT));

      expect(error).toMatchObject({ code: 'MEMBERSHIP_EXISTS', status: 409 });
      expect(await membershipModel.countDocuments().exec()).toBe(1);
    });

    it('answers 404 ORGANIZATION_NOT_FOUND when the organization does not exist', async () => {
      const userId = await createUserId();

      const error = await errorOf(service.addMembership(MISSING_ID, buildMembershipInput(userId), SYSTEM_CONTEXT));

      expect(error).toMatchObject({ code: 'ORGANIZATION_NOT_FOUND', status: 404 });
    });

    it('answers 404 USER_NOT_FOUND when the account does not exist', async () => {
      const organizationId = await createOrganizationId();

      const error = await errorOf(
        service.addMembership(organizationId, buildMembershipInput(MISSING_ID), SYSTEM_CONTEXT),
      );

      expect(error).toMatchObject({ code: 'USER_NOT_FOUND', status: 404 });
      expect(await membershipModel.countDocuments().exec()).toBe(0);
    });

    it('answers 409 MEMBERSHIP_EXISTS for a duplicate scope-less membership and audits only the first', async () => {
      const [organizationId, userId] = await Promise.all([createOrganizationId(), createUserId()]);
      await service.addMembership(organizationId, buildMembershipInput(userId), SYSTEM_CONTEXT);

      const error = await errorOf(service.addMembership(organizationId, buildMembershipInput(userId), SYSTEM_CONTEXT));

      expect(error).toMatchObject({ code: 'MEMBERSHIP_EXISTS', status: 409 });
      expect(await membershipModel.countDocuments().exec()).toBe(1);
      expect((await auditActions()).filter((action) => action === 'membership.created')).toHaveLength(1);
    });

    it('leaves neither the membership nor the audit entry when the transaction aborts', async () => {
      const [organizationId, userId] = await Promise.all([createOrganizationId(), createUserId()]);
      // The audit entry is checked after the membership is written; a bad request id makes it fail.
      const badContext: AuditContext = { actor: { type: 'system' }, requestId: 'not a safe request id' };

      const error = await errorOf(service.addMembership(organizationId, buildMembershipInput(userId), badContext));

      expect(error).toMatchObject({ name: 'InvalidAuditEntryError', field: 'requestId' });
      expect(await membershipModel.countDocuments().exec()).toBe(0);
      expect(await auditActions()).toEqual(['organization.created']);
    });

    it('removes a membership of the organization and audits it', async () => {
      const [organizationId, userId] = await Promise.all([createOrganizationId(), createUserId()]);
      const created = await service.addMembership(organizationId, buildMembershipInput(userId), SYSTEM_CONTEXT);

      await service.removeMembership(organizationId, created.id, USER_CONTEXT);

      const entry = await auditLogModel.findOne({ action: 'membership.deleted' }).lean().exec();
      expect(await membershipModel.countDocuments().exec()).toBe(0);
      expect(entry).toMatchObject({ actorType: 'user', entityType: 'membership' });
      expect(entry).not.toHaveProperty('changedFields');
      expect(entry?.entityId?.toHexString()).toBe(created.id);
    });

    it('answers 404 MEMBERSHIP_NOT_FOUND for a membership of another organization and keeps it', async () => {
      const [ownOrganizationId, otherOrganizationId, userId] = await Promise.all([
        createOrganizationId(),
        createOrganizationId(),
        createUserId(),
      ]);
      const other = await service.addMembership(otherOrganizationId, buildMembershipInput(userId), SYSTEM_CONTEXT);

      const error = await errorOf(service.removeMembership(ownOrganizationId, other.id, USER_CONTEXT));

      expect(error).toMatchObject({ code: 'MEMBERSHIP_NOT_FOUND', status: 404 });
      expect(await membershipModel.countDocuments().exec()).toBe(1);
      expect(await auditActions()).not.toContain('membership.deleted');
    });

    it('answers 404 MEMBERSHIP_NOT_FOUND for a missing membership', async () => {
      const organizationId = await createOrganizationId();

      const error = await errorOf(service.removeMembership(organizationId, MISSING_ID, USER_CONTEXT));

      expect(error).toMatchObject({ code: 'MEMBERSHIP_NOT_FOUND', status: 404 });
    });

    it('finds every membership of an account across organizations as plain records', async () => {
      const [firstId, secondId, userId, otherUserId] = await Promise.all([
        createOrganizationId(),
        createOrganizationId(),
        createUserId(),
        createUserId(),
      ]);
      await service.addMembership(firstId, buildMembershipInput(userId), SYSTEM_CONTEXT);
      await service.addMembership(secondId, buildMembershipInput(userId, { role: 'roleB' }), SYSTEM_CONTEXT);
      await service.addMembership(firstId, buildMembershipInput(otherUserId), SYSTEM_CONTEXT);

      const found = await service.findMembershipsOfUser(userId);

      expect(found.map(({ organizationId, role }) => ({ organizationId, role }))).toEqual([
        { organizationId: firstId, role: 'roleA' },
        { organizationId: secondId, role: 'roleB' },
      ]);
      expect(found.every((record) => Object.getPrototypeOf(record) === Object.prototype)).toBe(true);
    });

    it('finds only the memberships of active organizations, with their scope and organization, as plain records', async () => {
      const [active, inactiveId, userId] = await Promise.all([
        service.createOrganization(buildOrganizationInput(), SYSTEM_CONTEXT),
        createOrganizationId(),
        createUserId(),
      ]);
      const activeId = active.id;
      await service.addMembership(activeId, buildMembershipInput(userId, { scope: TEAM_SCOPE }), SYSTEM_CONTEXT);
      await service.addMembership(inactiveId, buildMembershipInput(userId), SYSTEM_CONTEXT);
      await organizationModel.updateOne({ _id: inactiveId }, { $set: { status: 'inactive' } }).exec();

      const found = await service.findActiveMembershipsOfUser(userId);

      expect(found).toEqual([
        {
          id: expect.stringMatching(/^[0-9a-f]{24}$/) as unknown,
          userId,
          organizationId: activeId,
          organizationName: active.name,
          organizationSlug: active.slug,
          role: 'roleA',
          scope: TEAM_SCOPE,
          createdAt: expect.any(Date) as unknown,
        },
      ]);
      expect(Object.getPrototypeOf(found[0])).toBe(Object.prototype);
    });

    it('finds no active membership for an account without memberships or with a deleted organization', async () => {
      const [organizationId, userId] = await Promise.all([createOrganizationId(), createUserId()]);
      await service.addMembership(organizationId, buildMembershipInput(userId), SYSTEM_CONTEXT);
      await organizationModel.deleteOne({ _id: organizationId }).exec();

      const [ofDeleted, ofNobody] = await Promise.all([
        service.findActiveMembershipsOfUser(userId),
        service.findActiveMembershipsOfUser(MISSING_ID),
      ]);

      expect(ofDeleted).toEqual([]);
      expect(ofNobody).toEqual([]);
    });

    it('lists the memberships of one organization a page at a time', async () => {
      const [organizationId, otherId, firstUser, secondUser, thirdUser] = await Promise.all([
        createOrganizationId(),
        createOrganizationId(),
        createUserId(),
        createUserId(),
        createUserId(),
      ]);
      for (const userId of [firstUser, secondUser, thirdUser]) {
        await service.addMembership(organizationId, buildMembershipInput(userId), SYSTEM_CONTEXT);
      }
      await service.addMembership(otherId, buildMembershipInput(firstUser), SYSTEM_CONTEXT);

      const page = await service.listMemberships(organizationId, { page: 2, limit: 2 });

      expect(page).toMatchObject({ total: 3, page: 2, limit: 2 });
      expect(page.items.map((item) => item.userId)).toEqual([thirdUser]);
    });

    it('answers 404 ORGANIZATION_NOT_FOUND when listing the memberships of a missing organization', async () => {
      const error = await errorOf(service.listMemberships(MISSING_ID, { page: 1, limit: 20 }));

      expect(error).toMatchObject({ code: 'ORGANIZATION_NOT_FOUND', status: 404 });
    });
  });

  describe('memberships with accounts', () => {
    it('lists every membership of the organization with the public fields of its account', async () => {
      const [organizationId, otherId] = await Promise.all([createOrganizationId(), createOrganizationId()]);
      const named = await users.create(buildUserInput({ email: 'named1@example.test', displayName: 'Fake Ana' }));
      const unnamed = await users.create(buildUserInput({ email: 'unnamed1@example.test', displayName: undefined }));
      await service.addMembership(organizationId, { userId: named.id, role: 'roleA' }, SYSTEM_CONTEXT);
      await service.addMembership(
        organizationId,
        { userId: unnamed.id, role: 'roleB', scope: TEAM_SCOPE },
        SYSTEM_CONTEXT,
      );
      await service.addMembership(otherId, { userId: named.id, role: 'roleB' }, SYSTEM_CONTEXT);

      const page = await service.listMembershipsWithAccounts(organizationId, { page: 1, limit: 20 });

      expect(page).toMatchObject({ total: 2, page: 1, limit: 20 });
      expect(page.items).toEqual([
        expect.objectContaining({
          userId: named.id,
          organizationId,
          role: 'roleA',
          account: { email: 'named1@example.test', displayName: 'Fake Ana', active: true },
        }),
        expect.objectContaining({
          userId: unnamed.id,
          role: 'roleB',
          scope: TEAM_SCOPE,
          account: { email: 'unnamed1@example.test', active: true },
        }),
      ]);
    });

    it('marks the account of a deactivated user as not active and keeps its membership', async () => {
      const organizationId = await createOrganizationId();
      const userId = await createUserId();
      await service.addMembership(organizationId, { userId, role: 'roleA' }, SYSTEM_CONTEXT);
      await users.setStatus(userId, 'inactive');

      const page = await service.listMembershipsWithAccounts(organizationId, { page: 1, limit: 20 });

      expect(page.items).toEqual([
        expect.objectContaining({ userId, account: expect.objectContaining({ active: false }) }),
      ]);
    });

    it('pages the memberships, oldest first, with the total of the organization', async () => {
      const organizationId = await createOrganizationId();
      const [first, second, third] = await Promise.all([createUserId(), createUserId(), createUserId()]);
      for (const userId of [first, second, third]) {
        await service.addMembership(organizationId, buildMembershipInput(userId), SYSTEM_CONTEXT);
      }

      const firstPage = await service.listMembershipsWithAccounts(organizationId, { page: 1, limit: 2 });
      const secondPage = await service.listMembershipsWithAccounts(organizationId, { page: 2, limit: 2 });

      expect(firstPage).toMatchObject({ total: 3, page: 1, limit: 2 });
      expect(firstPage.items.map(({ userId }) => userId)).toEqual([first, second]);
      expect(secondPage).toMatchObject({ total: 3, page: 2, limit: 2 });
      expect(secondPage.items.map(({ userId }) => userId)).toEqual([third]);
    });

    it('answers 404 ORGANIZATION_NOT_FOUND for a missing organization', async () => {
      const error = await errorOf(service.listMembershipsWithAccounts(MISSING_ID, { page: 1, limit: 20 }));

      expect(error).toMatchObject({ code: 'ORGANIZATION_NOT_FOUND', status: 404 });
    });

    it('fails the whole page, never skipping it, when a membership points to a missing account', async () => {
      const organizationId = await createOrganizationId();
      await service.addMembership(organizationId, buildMembershipInput(await createUserId()), SYSTEM_CONTEXT);
      await memberships.create({ userId: MISSING_ID, organizationId, role: 'roleA' });

      const error = await errorOf(service.listMembershipsWithAccounts(organizationId, { page: 1, limit: 20 }));

      expect(error).toBeInstanceOf(Error);
      expect(error).not.toHaveProperty('code');
    });
  });

  describe('delegated memberships', () => {
    const DELEGATED = { role: 'roleB', scope: TEAM_SCOPE } as const;
    const OTHER_SCOPE = { type: 'team', id: '665f1c2e8a1b2c3d4e5f6a71' } as const;

    async function membershipActions(): Promise<string[]> {
      return (await auditActions()).filter((action) => action.startsWith('membership.'));
    }

    async function createUser(overrides: Parameters<typeof buildUserInput>[0] = {}) {
      return users.create(buildUserInput(overrides));
    }

    it('gives the account with the email, in any case and with spaces, the delegable role and scope, and audits it', async () => {
      const organizationId = await createOrganizationId();
      const user = await createUser({ email: 'delegate1@example.test', displayName: 'Fake Delegate' });

      const created = await service.addDelegatedMembership(
        organizationId,
        { email: '  Delegate1@EXAMPLE.test ', ...DELEGATED },
        USER_CONTEXT,
      );

      expect(created).toMatchObject({
        userId: user.id,
        organizationId,
        role: 'roleB',
        scope: TEAM_SCOPE,
        account: { email: 'delegate1@example.test', displayName: 'Fake Delegate', active: true },
      });
      const [entry] = await auditLogModel.find({ action: 'membership.created' }).lean().exec();
      expect(entry).toMatchObject({
        action: 'membership.created',
        entityId: new Types.ObjectId(created.id),
        changedFields: ['userId', 'role', 'scope'],
      });
      expect(JSON.stringify(entry)).not.toContain('delegate1@example.test');
    });

    it('answers 404 USER_NOT_FOUND alike for an unknown email and an inactive account', async () => {
      const organizationId = await createOrganizationId();
      const inactive = await createUser();
      await users.setStatus(inactive.id, 'inactive');

      const unknown = await errorOf(
        service.addDelegatedMembership(organizationId, { email: 'nobody@example.test', ...DELEGATED }, SYSTEM_CONTEXT),
      );
      const ofInactive = await errorOf(
        service.addDelegatedMembership(organizationId, { email: inactive.email, ...DELEGATED }, SYSTEM_CONTEXT),
      );

      expect(unknown).toMatchObject({ code: 'USER_NOT_FOUND', status: 404 });
      expect(ofInactive).toMatchObject({ code: 'USER_NOT_FOUND', status: 404 });
      expect(await membershipModel.countDocuments().exec()).toBe(0);
    });

    it('answers 409 MEMBERSHIP_EXISTS for the same account, role and scope twice', async () => {
      const organizationId = await createOrganizationId();
      const user = await createUser();
      await service.addDelegatedMembership(organizationId, { email: user.email, ...DELEGATED }, SYSTEM_CONTEXT);

      const error = await errorOf(
        service.addDelegatedMembership(organizationId, { email: user.email, ...DELEGATED }, SYSTEM_CONTEXT),
      );

      expect(error).toMatchObject({ code: 'MEMBERSHIP_EXISTS', status: 409 });
      expect(await membershipActions()).toEqual(['membership.created']);
    });

    it('answers 404 ORGANIZATION_NOT_FOUND for a missing organization', async () => {
      const user = await createUser();

      const error = await errorOf(
        service.addDelegatedMembership(MISSING_ID, { email: user.email, ...DELEGATED }, SYSTEM_CONTEXT),
      );

      expect(error).toMatchObject({ code: 'ORGANIZATION_NOT_FOUND', status: 404 });
    });

    it('answers 403 FORBIDDEN for a role that is not delegable, before reading anything', async () => {
      const user = await createUser();

      const add = await errorOf(
        service.addDelegatedMembership(MISSING_ID, { email: user.email, role: 'roleA' }, SYSTEM_CONTEXT),
      );
      const remove = await errorOf(
        service.removeDelegatedMembership(MISSING_ID, MISSING_ID, { role: 'roleA' }, SYSTEM_CONTEXT),
      );
      const list = await errorOf(
        service.listDelegatedMemberships(MISSING_ID, { role: 'roleA' }, { page: 1, limit: 20 }),
      );

      for (const error of [add, remove, list]) expect(error).toMatchObject({ code: 'FORBIDDEN', status: 403 });
    });

    it('joins the caller transaction: an abort of the caller leaves no membership and no audit entry', async () => {
      const organizationId = await createOrganizationId();
      const user = await createUser();

      await errorOf(
        connection.transaction(async (session) => {
          await service.addDelegatedMembership(
            organizationId,
            { email: user.email, ...DELEGATED },
            SYSTEM_CONTEXT,
            session,
          );
          throw new Error('fake failure after the grant');
        }),
      );

      expect(await membershipModel.countDocuments().exec()).toBe(0);
      expect(await membershipActions()).toEqual([]);
    });

    it('removes only a membership of the role and scope given, and audits it', async () => {
      const organizationId = await createOrganizationId();
      const user = await createUser();
      const delegated = await service.addDelegatedMembership(
        organizationId,
        { email: user.email, ...DELEGATED },
        SYSTEM_CONTEXT,
      );
      const otherScope = await service.addDelegatedMembership(
        organizationId,
        { email: user.email, role: 'roleB', scope: OTHER_SCOPE },
        SYSTEM_CONTEXT,
      );
      const admin = await service.addMembership(organizationId, { userId: user.id, role: 'roleA' }, SYSTEM_CONTEXT);
      const unscoped = await service.addMembership(organizationId, { userId: user.id, role: 'roleB' }, SYSTEM_CONTEXT);

      const errors = await Promise.all(
        [otherScope.id, admin.id, unscoped.id].map((id) =>
          errorOf(service.removeDelegatedMembership(organizationId, id, DELEGATED, SYSTEM_CONTEXT)),
        ),
      );
      const ofOtherOrganization = await errorOf(
        service.removeDelegatedMembership(await createOrganizationId(), delegated.id, DELEGATED, SYSTEM_CONTEXT),
      );
      await service.removeDelegatedMembership(organizationId, delegated.id, DELEGATED, USER_CONTEXT);

      for (const error of [...errors, ofOtherOrganization]) {
        expect(error).toMatchObject({ code: 'MEMBERSHIP_NOT_FOUND', status: 404 });
      }
      const left = await membershipModel.find().lean().exec();
      expect(left.map(({ _id }) => _id.toHexString()).sort()).toEqual([otherScope.id, admin.id, unscoped.id].sort());
      expect((await auditActions()).at(-1)).toBe('membership.deleted');
    });

    it('removes a delegable membership without scope only with a filter without scope', async () => {
      const organizationId = await createOrganizationId();
      const user = await createUser();
      const unscoped = await service.addMembership(organizationId, { userId: user.id, role: 'roleB' }, SYSTEM_CONTEXT);

      await service.removeDelegatedMembership(organizationId, unscoped.id, { role: 'roleB' }, SYSTEM_CONTEXT);

      expect(await membershipModel.countDocuments().exec()).toBe(0);
    });

    it('lists only the memberships of the role and scope, a page at a time, with their accounts', async () => {
      const organizationId = await createOrganizationId();
      const [first, second, inactive] = await Promise.all([createUser(), createUser(), createUser()]);
      for (const user of [first, second, inactive]) {
        await service.addDelegatedMembership(organizationId, { email: user.email, ...DELEGATED }, SYSTEM_CONTEXT);
      }
      await users.setStatus(inactive.id, 'inactive');
      await service.addDelegatedMembership(
        organizationId,
        { email: first.email, role: 'roleB', scope: OTHER_SCOPE },
        SYSTEM_CONTEXT,
      );
      await service.addMembership(organizationId, { userId: second.id, role: 'roleA' }, SYSTEM_CONTEXT);

      const firstPage = await service.listDelegatedMemberships(organizationId, DELEGATED, { page: 1, limit: 2 });
      const secondPage = await service.listDelegatedMemberships(organizationId, DELEGATED, { page: 2, limit: 2 });

      expect(firstPage).toMatchObject({ total: 3, page: 1, limit: 2 });
      expect(firstPage.items.map(({ account }) => account.email)).toEqual([first.email, second.email]);
      expect(secondPage.items).toEqual([
        expect.objectContaining({ userId: inactive.id, account: expect.objectContaining({ active: false }) }),
      ]);
    });
  });

  describe('members of a role (for domain endpoints)', () => {
    async function memberOf(
      organizationId: string,
      role: string,
      overrides: Parameters<typeof buildUserInput>[0] = {},
    ) {
      const user = await users.create(buildUserInput(overrides));
      await service.addMembership(organizationId, { userId: user.id, role }, SYSTEM_CONTEXT);
      return user;
    }

    it('says whether an account holds the role in the organization with an active account', async () => {
      const [organizationId, otherId] = await Promise.all([createOrganizationId(), createOrganizationId()]);
      const member = await memberOf(organizationId, 'roleB');
      const admin = await memberOf(organizationId, 'roleA');
      const inactive = await memberOf(organizationId, 'roleB');
      await users.setStatus(inactive.id, 'inactive');

      expect(await service.hasActiveMembership(organizationId, member.id, 'roleB')).toBe(true);
      expect(await service.hasActiveMembership(otherId, member.id, 'roleB')).toBe(false);
      expect(await service.hasActiveMembership(organizationId, admin.id, 'roleB')).toBe(false);
      expect(await service.hasActiveMembership(organizationId, inactive.id, 'roleB')).toBe(false);
      expect(await service.hasActiveMembership(organizationId, MISSING_ID, 'roleB')).toBe(false);
    });

    it('counts a membership of the role with a scope as holding the role', async () => {
      const organizationId = await createOrganizationId();
      const user = await users.create(buildUserInput());
      await service.addMembership(
        organizationId,
        { userId: user.id, role: 'roleB', scope: TEAM_SCOPE },
        SYSTEM_CONTEXT,
      );

      const holds = await service.hasActiveMembership(organizationId, user.id, 'roleB');

      expect(holds).toBe(true);
    });

    it('stops answering true once the membership is removed', async () => {
      const organizationId = await createOrganizationId();
      const member = await memberOf(organizationId, 'roleB');
      const [membership] = await memberships.findByUser(member.id);
      if (membership === undefined) throw new Error('expected a membership');

      await service.removeMembership(organizationId, membership.id, SYSTEM_CONTEXT);

      expect(await service.hasActiveMembership(organizationId, member.id, 'roleB')).toBe(false);
    });

    it('lists the active accounts of a role once each, by display name then email, with public fields only', async () => {
      const organizationId = await createOrganizationId();
      const zed = await memberOf(organizationId, 'roleB', { email: 'zed@example.test', displayName: 'Fake Ana' });
      const ana = await memberOf(organizationId, 'roleB', { email: 'ana@example.test', displayName: 'fake ana' });
      const nameless = await memberOf(organizationId, 'roleB', { email: 'aaa@example.test', displayName: undefined });
      const inactive = await memberOf(organizationId, 'roleB');
      await users.setStatus(inactive.id, 'inactive');
      await memberOf(organizationId, 'roleA');
      await service.addMembership(organizationId, { userId: ana.id, role: 'roleB', scope: TEAM_SCOPE }, SYSTEM_CONTEXT);

      const listed = await service.listMembershipsOfRole(organizationId, 'roleB');

      expect(listed).toStrictEqual([
        { userId: ana.id, email: 'ana@example.test', displayName: 'fake ana' },
        { userId: zed.id, email: 'zed@example.test', displayName: 'Fake Ana' },
        { userId: nameless.id, email: 'aaa@example.test' },
      ]);
    });

    it('reads the public fields of accounts by id, active or not, leaving unknown ids out', async () => {
      const user = await users.create(buildUserInput({ email: 'public1@example.test', displayName: 'Fake Public' }));
      await users.setStatus(user.id, 'inactive');

      const accounts = await service.findAccounts([user.id, MISSING_ID]);

      expect(accounts).toStrictEqual([
        { id: user.id, email: 'public1@example.test', displayName: 'Fake Public', active: false },
      ]);
    });
  });
});
