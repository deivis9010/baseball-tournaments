import { ERROR_CODES, USER_STATUSES, type ValidationErrorDetails } from '@baseball-tournaments/contracts/core';
import { HttpStatus, Injectable } from '@nestjs/common';
import type { ClientSession } from 'mongoose';
import { DuplicateKeyError } from '../../common/database/duplicate-key-error';
import { AppError } from '../../common/errors/app-error';
import { Clock } from '../../common/time/clock';
import { AppConfigService } from '../config/app-config.service';
import { PasswordHasher } from './password-hasher';
import { passwordPolicyViolations } from './password-policy';
import { UsersRepository } from './users.repository';
import type { CreateUserInput, LoginLockoutState, UserRecord } from './users.types';

/** Field reported when a new password breaks the policy; the name used by the password request bodies. */
export const NEW_PASSWORD_FIELD = 'newPassword';

const MS_PER_MINUTE = 60_000;

/**
 * Business rules of accounts. It knows nothing about HTTP or Mongoose models: it takes plain inputs
 * and string ids, returns plain records and throws `AppError` with a code. The endpoints that use it
 * come with the auth and user administration tasks.
 *
 * Errors: a missing id → 404 USER_NOT_FOUND. A duplicate email → 409 USER_EMAIL_TAKEN, without the
 * driver error as `cause` (it holds the email). A password that breaks the policy → 400
 * VALIDATION_FAILED with `details.fields` on `newPassword`, never echoing the password.
 */
@Injectable()
export class UsersService {
  constructor(
    private readonly repository: UsersRepository,
    private readonly hasher: PasswordHasher,
    private readonly clock: Clock,
    private readonly config: AppConfigService,
  ) {}

  /** Creates an account without a password (it gets one through a setup link). */
  async create(input: CreateUserInput, session?: ClientSession): Promise<UserRecord> {
    try {
      return await this.repository.create(input, session);
    } catch (error) {
      throw error instanceof DuplicateKeyError
        ? new AppError(ERROR_CODES.USER_EMAIL_TAKEN, HttpStatus.CONFLICT)
        : error;
    }
  }

  /**
   * Checks the policy, hashes and stores a new password. The store also revokes the account's
   * sessions (`tokenVersion`), clears `mustChangePassword` and the lockout. Checking the current
   * password or a setup token is the caller's job.
   */
  async changePassword(id: string, newPassword: string, session?: ClientSession): Promise<UserRecord> {
    const user = await this.repository.findById(id, session);
    if (user === null) throw notFound();
    assertPasswordPolicy(newPassword, user.email);
    const updated = await this.repository.setPassword(id, await this.hasher.hash(newPassword), session);
    if (updated === null) throw notFound();
    return updated;
  }

  /** Marks the account inactive; it can no longer sign in and its sessions die. */
  async deactivate(id: string, session?: ClientSession): Promise<UserRecord> {
    const updated = await this.repository.setStatus(id, USER_STATUSES.INACTIVE, session);
    if (updated === null) throw notFound();
    return updated;
  }

  /** Counts a failed login with the configured lockout and the current time; returns the new state. */
  async registerFailedLogin(id: string, session?: ClientSession): Promise<LoginLockoutState> {
    const { maxAttempts, lockoutMinutes } = this.config.loginLockout;
    const state = await this.repository.registerFailedLogin(
      id,
      this.clock.now(),
      { maxAttempts, lockoutMs: lockoutMinutes * MS_PER_MINUTE },
      session,
    );
    if (state === null) throw notFound();
    return state;
  }
}

/** Throws 400 VALIDATION_FAILED, with the broken rules as constraints, when the password is not acceptable. */
export function assertPasswordPolicy(password: string, email: string): void {
  const constraints = passwordPolicyViolations(password, email);
  if (constraints.length === 0) return;
  const details: ValidationErrorDetails = { fields: [{ field: NEW_PASSWORD_FIELD, constraints }] };
  throw new AppError(ERROR_CODES.VALIDATION_FAILED, HttpStatus.BAD_REQUEST, details);
}

function notFound(): AppError {
  return new AppError(ERROR_CODES.USER_NOT_FOUND, HttpStatus.NOT_FOUND);
}
