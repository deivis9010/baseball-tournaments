import { type PlatformRole, USER_STATUSES, type UserStatus } from '@baseball-tournaments/contracts/core';
import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import mongoose, { type ClientSession, type Model, type PipelineStage, type UpdateQuery } from 'mongoose';
import { toDuplicateKeyError } from '../../common/database/duplicate-key-error';
import { type Page, type PageRequest, skipFor } from '../../common/database/page';
import { normalizeEmail } from './normalize-email';
import { User, type UserStored } from './schemas/user.schema';
import type {
  CreateUserData,
  LoginLockoutPolicy,
  LoginLockoutState,
  UserRecord,
  UserWithSecretRecord,
} from './users.types';

/** Projection that adds the fields hidden by default (`select: false`). */
const WITH_SECRET = '+passwordHash';

/** Keeps a lockout update state-only: the lockout fields, nothing else. */
const LOCKOUT_PROJECTION = { failedLoginCount: 1, lockedUntil: 1 } as const;

/**
 * By email. The email is unique, so the order is already total (pages never overlap or skip) without an
 * `_id` tiebreaker; adding one would not match the `{ email: 1 }` index and force an in-memory SORT.
 */
const LIST_SORT = { email: 1 } as const;

/**
 * Queries of the `users` collection. Ids arrive as valid ObjectId strings. It returns plain records,
 * never documents, and never the password hash except from `findByEmailWithSecret`.
 *
 * Every write accepts an optional `ClientSession`, so a service can join it with other writes (the
 * audit log) in one transaction.
 *
 * Errors: a missing id → `null` / `false`. A duplicate `email` → `DuplicateKeyError` (the service
 * turns it into a 409). A Mongoose `ValidationError` propagates as it is (400 VALIDATION_FAILED).
 */
@Injectable()
export class UsersRepository {
  constructor(@InjectModel(User.name) private readonly userModel: Model<User>) {}

  async create(data: CreateUserData, session?: ClientSession): Promise<UserRecord> {
    try {
      const created = await new this.userModel({
        ...data,
        email: normalizeEmail(data.email),
        ...(data.platformRoles === undefined ? {} : { platformRoles: [...data.platformRoles] }),
      }).save({ session });
      return toUserRecord(created.toObject<UserStored>());
    } catch (error) {
      throw toDuplicateKeyError(error);
    }
  }

  /** `session` lets a read inside a transaction see the transaction's own writes. */
  async findById(id: string, session?: ClientSession): Promise<UserRecord | null> {
    const found = await this.userModel.findById(id, undefined, { session }).lean<UserStored>().exec();
    return found === null ? null : toUserRecord(found);
  }

  /** The account with this email, normalized first (trim + lowercase), the exact stored match only. */
  async findByEmail(email: string, session?: ClientSession): Promise<UserRecord | null> {
    const found = await this.userModel
      .findOne({ email: normalizeEmail(email) }, undefined, { session })
      .lean<UserStored>()
      .exec();
    return found === null ? null : toUserRecord(found);
  }

  /**
   * The accounts with these ids, in no particular order; a missing id is left out. The `$in` is wrapped
   * with `mongoose.trusted()` (the connection has `sanitizeFilter` on); the ids are stored ids, never raw input.
   */
  async findByIds(ids: readonly string[], session?: ClientSession): Promise<UserRecord[]> {
    if (ids.length === 0) return [];
    const found = await this.userModel
      .find({ _id: mongoose.trusted({ $in: [...ids] }) }, undefined, { session })
      .lean<UserStored[]>()
      .exec();
    return found.map(toUserRecord);
  }

  /**
   * One page of every account, whatever its status (platform administration), sorted by email. With
   * `emailPrefix` (normalized first: trim + lowercase), only the accounts whose email starts with it.
   *
   * The prefix is matched literally: its regular expression characters are escaped, so `.*` or `a+`
   * cannot widen the match or cost a backtracking scan (ReDoS). The pattern is anchored (`^`) and
   * case-sensitive on the stored lowercase email, so it is a range scan of the unique `email` index.
   * It is a `RegExp` value, not an operator object, so `sanitizeFilter` leaves it as it is and no
   * `mongoose.trusted()` is needed. Never the password hash or the lockout counters.
   */
  async findPage(request: PageRequest, emailPrefix?: string): Promise<Page<UserRecord>> {
    const prefix = normalizeEmail(emailPrefix ?? '');
    const query = prefix === '' ? {} : { email: startingWith(prefix) };
    const [found, total] = await Promise.all([
      this.userModel
        .find(query)
        .sort(LIST_SORT)
        .skip(skipFor(request))
        .limit(request.limit)
        .lean<UserStored[]>()
        .exec(),
      this.userModel.countDocuments(query).exec(),
    ]);
    return { items: found.map(toUserRecord), total };
  }

  /** The account with its password hash and lockout state. Only the login flow calls it. */
  async findByEmailWithSecret(email: string): Promise<UserWithSecretRecord | null> {
    const found = await this.userModel
      .findOne({ email: normalizeEmail(email) })
      .select(WITH_SECRET)
      .lean<UserStored>()
      .exec();
    return found === null ? null : toUserWithSecretRecord(found);
  }

  /** The account with its password hash and lockout state, by id. Only the password change calls it. */
  async findByIdWithSecret(id: string): Promise<UserWithSecretRecord | null> {
    const found = await this.userModel.findById(id).select(WITH_SECRET).lean<UserStored>().exec();
    return found === null ? null : toUserWithSecretRecord(found);
  }

  /**
   * Stores a new password hash. In the same update: `tokenVersion` goes up (every session issued
   * before dies), `mustChangePassword` is cleared and the lockout is reset.
   *
   * Optimistic concurrency: the update only applies while the account still has
   * `expectedTokenVersion`, the version the caller read before deciding. Another password change or
   * a deactivation in between raised it, so this one matches nothing and returns `null` (as for a
   * missing id): the caller lost the race and must not act as if it had won.
   */
  async setPassword(
    id: string,
    passwordHash: string,
    expectedTokenVersion: number,
    session?: ClientSession,
  ): Promise<UserRecord | null> {
    const updated = await this.userModel
      .findOneAndUpdate(
        { _id: id, tokenVersion: expectedTokenVersion },
        {
          $set: { passwordHash, mustChangePassword: false, failedLoginCount: 0 },
          $unset: { lockedUntil: 1 },
          $inc: { tokenVersion: 1 },
        },
        { returnDocument: 'after', runValidators: true, session },
      )
      .lean<UserStored>()
      .exec();
    return updated === null ? null : toUserRecord(updated);
  }

  /**
   * Counts one failed login in a single atomic update (an aggregation pipeline), so concurrent
   * failures can neither lose a count nor skip the lock:
   * - while a lock is in force (`lockedUntil > now`), nothing changes: attempts during a lock do not
   *   count and do not extend it;
   * - otherwise the counter goes up, and when it reaches `maxAttempts` the account is locked until
   *   `now + lockoutMs` and the counter goes back to 0, so after the lock the account gets a full set
   *   of attempts again.
   *
   * Returns the state after the update, or `null` for a missing id.
   */
  async registerFailedLogin(
    id: string,
    now: Date,
    policy: LoginLockoutPolicy,
    session?: ClientSession,
  ): Promise<LoginLockoutState | null> {
    const updated = await this.userModel
      .findByIdAndUpdate(id, failedLoginPipeline(now, policy), {
        returnDocument: 'after',
        projection: LOCKOUT_PROJECTION,
        updatePipeline: true,
        session,
      })
      .lean<Pick<UserStored, 'failedLoginCount' | 'lockedUntil'>>()
      .exec();
    return updated === null ? null : toLoginLockoutState(updated);
  }

  /** Clears the counter and any lock (after a successful login). True when the account exists. */
  async resetFailedLogins(id: string, session?: ClientSession): Promise<boolean> {
    const { matchedCount } = await this.userModel
      .updateOne({ _id: id }, { $set: { failedLoginCount: 0 }, $unset: { lockedUntil: 1 } }, { session })
      .exec();
    return matchedCount === 1;
  }

  /**
   * How many active accounts other than `exceptId` hold the platform `role`. `session` makes it read
   * the transaction's snapshot. `$ne` is built here (not from input), so it is wrapped with
   * `mongoose.trusted()` for `sanitizeFilter`.
   */
  async countActiveWithPlatformRoleExcept(
    role: PlatformRole,
    exceptId: string,
    session?: ClientSession,
  ): Promise<number> {
    return this.userModel
      .countDocuments(
        { platformRoles: role, status: USER_STATUSES.ACTIVE, _id: mongoose.trusted({ $ne: exceptId }) },
        { session },
      )
      .exec();
  }

  /** Sets the status. Deactivating also raises `tokenVersion`, so the account's sessions die at once. */
  async setStatus(id: string, status: UserStatus, session?: ClientSession): Promise<UserRecord | null> {
    const update: UpdateQuery<User> =
      status === USER_STATUSES.INACTIVE ? { $set: { status }, $inc: { tokenVersion: 1 } } : { $set: { status } };
    return this.updateRecord(id, update, session);
  }

  /**
   * Writes the account inside `session`'s transaction only while it is active, and returns whether it
   * matched. The write is what matters: any other transaction that writes the same account before this
   * one commits, such as a deactivation, gets a write conflict and one of them is retried on a fresh
   * snapshot. A plain read would not conflict, so a check-then-insert could commit next to a concurrent
   * deactivation (write skew).
   *
   * It increases the internal `revision` (`$inc` creates it on an older account without one). An
   * increment always changes the document; a date or a same-value `$set` can leave it unchanged (the
   * same millisecond), and MongoDB raises no write conflict for an update that changes nothing.
   * `timestamps: false` keeps `updatedAt` as it is: issuing a link is not a change of the account.
   */
  async claimActive(id: string, session: ClientSession): Promise<boolean> {
    const { matchedCount } = await this.userModel
      .updateOne({ _id: id, status: USER_STATUSES.ACTIVE }, { $inc: { revision: 1 } }, { session, timestamps: false })
      .exec();
    return matchedCount === 1;
  }

  private async updateRecord(
    id: string,
    update: UpdateQuery<User>,
    session: ClientSession | undefined,
  ): Promise<UserRecord | null> {
    const updated = await this.userModel
      .findByIdAndUpdate(id, update, { returnDocument: 'after', runValidators: true, session })
      .lean<UserStored>()
      .exec();
    return updated === null ? null : toUserRecord(updated);
  }
}

/** The update pipeline of `registerFailedLogin`; see its comment for the rules. */
function failedLoginPipeline(now: Date, policy: LoginLockoutPolicy): PipelineStage[] {
  const isLocked = { $gt: ['$lockedUntil', now] };
  const reachedLimit = { $gte: ['$failedLoginCount', policy.maxAttempts] };
  return [
    {
      $set: {
        failedLoginCount: { $cond: [isLocked, '$failedLoginCount', { $add: ['$failedLoginCount', 1] }] },
      },
    },
    {
      $set: {
        // `'$lockedUntil'` keeps the current value, or leaves the field absent when there is none.
        lockedUntil: { $cond: [reachedLimit, new Date(now.getTime() + policy.lockoutMs), '$lockedUntil'] },
        failedLoginCount: { $cond: [reachedLimit, 0, '$failedLoginCount'] },
      },
    },
  ];
}

/** Matches a text that starts with `prefix` literally: its regular expression characters are escaped. */
function startingWith(prefix: string): RegExp {
  return new RegExp(`^${prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`);
}

/** Copies only the public fields, so no secret or internal key (`_id`, `$__`...) leaves the repository. */
function toUserRecord(stored: UserStored): UserRecord {
  return {
    id: stored._id.toHexString(),
    email: stored.email,
    ...(stored.displayName === undefined ? {} : { displayName: stored.displayName }),
    status: stored.status,
    platformRoles: [...stored.platformRoles],
    tokenVersion: stored.tokenVersion,
    mustChangePassword: stored.mustChangePassword,
    createdAt: stored.createdAt,
    updatedAt: stored.updatedAt,
  };
}

function toLoginLockoutState(stored: Pick<UserStored, 'failedLoginCount' | 'lockedUntil'>): LoginLockoutState {
  return {
    failedLoginCount: stored.failedLoginCount,
    ...(stored.lockedUntil === undefined ? {} : { lockedUntil: stored.lockedUntil }),
  };
}

function toUserWithSecretRecord(stored: UserStored): UserWithSecretRecord {
  return {
    ...toUserRecord(stored),
    ...toLoginLockoutState(stored),
    ...(stored.passwordHash === undefined ? {} : { passwordHash: stored.passwordHash }),
  };
}
