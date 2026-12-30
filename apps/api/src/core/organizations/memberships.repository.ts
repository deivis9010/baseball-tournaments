import { ORGANIZATION_STATUSES } from '@baseball-tournaments/contracts/core';
import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { type ClientSession, type Model, Types } from 'mongoose';
import { toDuplicateKeyError } from '../../common/database/duplicate-key-error';
import { type Page, type PageRequest, skipFor } from '../../common/database/page';
import type {
  ActiveMembershipRecord,
  CreateMembershipData,
  DelegatedMembershipFilter,
  MembershipRecord,
} from './organizations.types';
import { Membership, type MembershipStored } from './schemas/membership.schema';
import { ORGANIZATION_COLLECTION } from './schemas/organization.schema';

/** Oldest first; `_id` breaks ties of the same millisecond, so pages never overlap or skip. */
const DEFAULT_SORT = { createdAt: 1, _id: 1 } as const;

/** A membership joined with the name and slug of its active organization. */
interface ActiveMembershipStored extends MembershipStored {
  readonly organization: { readonly name: string; readonly slug: string };
}

/**
 * Queries of the `memberships` collection. Ids arrive as valid ObjectId strings. It returns plain
 * records, never documents. Every write accepts an optional `ClientSession`, so the service joins it
 * with the audit log entry in one transaction.
 *
 * Scoping (OWASP A01): every query on one membership also filters by its organization, so a
 * membership of another organization looks missing.
 *
 * Errors: a missing membership → `null`. A duplicate (account, organization, role, scope) →
 * `DuplicateKeyError`. A Mongoose `ValidationError` propagates as it is (400 VALIDATION_FAILED).
 */
@Injectable()
export class MembershipsRepository {
  constructor(@InjectModel(Membership.name) private readonly membershipModel: Model<Membership>) {}

  async create(data: CreateMembershipData, session?: ClientSession): Promise<MembershipRecord> {
    try {
      const created = await new this.membershipModel({
        userId: data.userId,
        organizationId: data.organizationId,
        role: data.role,
        // A copy of the scope as given, so the schema (`strict: 'throw'`) sees and rejects any extra key.
        ...(data.scope === undefined ? {} : { scope: { ...data.scope } }),
      }).save({ session });
      return toMembershipRecord(created.toObject<MembershipStored>());
    } catch (error) {
      throw toDuplicateKeyError(error);
    }
  }

  /** Deletes the membership only if it belongs to `organizationId`; returns it, or `null` when there was none. */
  async deleteInOrganization(
    organizationId: string,
    membershipId: string,
    session?: ClientSession,
  ): Promise<MembershipRecord | null> {
    const deleted = await this.membershipModel
      .findOneAndDelete({ _id: membershipId, organizationId }, { session })
      .lean<MembershipStored>()
      .exec();
    return deleted === null ? null : toMembershipRecord(deleted);
  }

  /**
   * Deletes the membership only if it belongs to `organizationId` and has exactly the role and scope of
   * `filter`; returns it, or `null` when there was none (missing, another organization, role or scope).
   */
  async deleteMatching(
    organizationId: string,
    membershipId: string,
    filter: DelegatedMembershipFilter,
    session?: ClientSession,
  ): Promise<MembershipRecord | null> {
    const deleted = await this.membershipModel
      .findOneAndDelete({ _id: membershipId, ...matching(organizationId, filter) }, { session })
      .lean<MembershipStored>()
      .exec();
    return deleted === null ? null : toMembershipRecord(deleted);
  }

  /** One page of the memberships of `organizationId` with exactly the role and scope of `filter`, oldest first. */
  async findPageMatching(
    organizationId: string,
    filter: DelegatedMembershipFilter,
    request: PageRequest,
  ): Promise<Page<MembershipRecord>> {
    const query = matching(organizationId, filter);
    const [found, total] = await Promise.all([
      this.membershipModel
        .find(query)
        .sort(DEFAULT_SORT)
        .skip(skipFor(request))
        .limit(request.limit)
        .lean<MembershipStored[]>()
        .exec(),
      this.membershipModel.countDocuments(query).exec(),
    ]);
    return { items: found.map(toMembershipRecord), total };
  }

  /** Every membership of an account (index `{ userId: 1 }`); an account holds a handful at most. */
  async findByUser(userId: string): Promise<MembershipRecord[]> {
    const found = await this.membershipModel.find({ userId }).sort({ _id: 1 }).lean<MembershipStored[]>().exec();
    return found.map(toMembershipRecord);
  }

  /**
   * The memberships of an account whose organization exists and is active, with the name and slug of
   * that organization, in one round trip: an aggregation that joins each membership with its
   * organization by `_id` (index `{ userId: 1 }`, then the `_id` index of `organizations`) and drops the
   * ones without an active organization. Only the account's own memberships are read, so it never
   * names an organization the account does not belong to. The session guard calls it on every request,
   * so deactivating an organization takes effect at once.
   * Aggregations are not cast by Mongoose, so the id is converted here.
   */
  async findByUserInActiveOrganizations(userId: string): Promise<ActiveMembershipRecord[]> {
    const found = await this.membershipModel
      .aggregate<ActiveMembershipStored>([
        { $match: { userId: new Types.ObjectId(userId) } },
        {
          $lookup: {
            from: ORGANIZATION_COLLECTION,
            localField: 'organizationId',
            foreignField: '_id',
            pipeline: [
              { $match: { status: ORGANIZATION_STATUSES.ACTIVE } },
              { $project: { _id: 0, name: 1, slug: 1 } },
            ],
            as: 'activeOrganization',
          },
        },
        { $match: { activeOrganization: { $ne: [] } } },
        // `_id` is unique, so the join holds exactly one organization.
        { $set: { organization: { $first: '$activeOrganization' } } },
        { $project: { activeOrganization: 0 } },
        { $sort: { _id: 1 } },
      ])
      .exec();
    return found.map(toActiveMembershipRecord);
  }

  /**
   * Whether `userId` holds a membership of `role` in `organizationId`, with any scope. Plain equality on
   * the `{ userId: 1 }` index (an account holds a handful of memberships).
   */
  async existsWithRole(
    organizationId: string,
    userId: string,
    role: string,
    session?: ClientSession,
  ): Promise<boolean> {
    const found = await this.membershipModel
      .findOne({ userId, organizationId, role }, { _id: 1 }, { session })
      .lean()
      .exec();
    return found !== null;
  }

  /**
   * The memberships of `role` in `organizationId`, with any scope, oldest first, at most `limit` (index
   * `{ organizationId: 1 }`).
   */
  async findByOrganizationAndRole(organizationId: string, role: string, limit: number): Promise<MembershipRecord[]> {
    const found = await this.membershipModel
      .find({ organizationId, role })
      .sort(DEFAULT_SORT)
      .limit(limit)
      .lean<MembershipStored[]>()
      .exec();
    return found.map(toMembershipRecord);
  }

  async findPageByOrganization(organizationId: string, request: PageRequest): Promise<Page<MembershipRecord>> {
    const [found, total] = await Promise.all([
      this.membershipModel
        .find({ organizationId })
        .sort(DEFAULT_SORT)
        .skip(skipFor(request))
        .limit(request.limit)
        .lean<MembershipStored[]>()
        .exec(),
      this.membershipModel.countDocuments({ organizationId }).exec(),
    ]);
    return { items: found.map(toMembershipRecord), total };
  }
}

/**
 * The filter of the memberships of one organization with this role and scope. Plain equality only (no
 * operator, so `sanitizeFilter` keeps it as it is): `scope: null` matches the memberships without scope.
 * It uses the `{ organizationId: 1 }` index.
 */
function matching(organizationId: string, filter: DelegatedMembershipFilter): Record<string, unknown> {
  return {
    organizationId,
    role: filter.role,
    ...(filter.scope === undefined
      ? { scope: null }
      : { 'scope.type': filter.scope.type, 'scope.id': filter.scope.id }),
  };
}

/** A membership record plus the name and slug of its organization. */
function toActiveMembershipRecord(stored: ActiveMembershipStored): ActiveMembershipRecord {
  return {
    ...toMembershipRecord(stored),
    organizationName: stored.organization.name,
    organizationSlug: stored.organization.slug,
  };
}

/** Copies only the known fields, ids as strings, `scope` only when present. */
function toMembershipRecord(stored: MembershipStored): MembershipRecord {
  return {
    id: stored._id.toHexString(),
    userId: stored.userId.toHexString(),
    organizationId: stored.organizationId.toHexString(),
    role: stored.role,
    ...(stored.scope === undefined ? {} : { scope: { type: stored.scope.type, id: stored.scope.id } }),
    createdAt: stored.createdAt,
  };
}
