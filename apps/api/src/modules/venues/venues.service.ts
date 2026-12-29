import type { GeoLocation } from '@baseball-tournaments/contracts/baseball';
import type { PaginatedResponse } from '@baseball-tournaments/contracts/core';
import { HttpStatus, Injectable } from '@nestjs/common';
import type { ClientSession } from 'mongoose';
import type { PageRequest } from '../../common/database/page';
import { AppError } from '../../common/errors/app-error';
import type { DomainAuditAction } from '../../core/audit-log/audit-actions';
import { type AuditContext, auditContextFields } from '../../core/audit-log/audit-actor';
import { AuditLogService } from '../../core/audit-log/audit-log.service';
import { TransactionRunner } from '../../core/database/transaction-runner';
import { BASEBALL_AUDIT_ACTIONS } from '../league/baseball-audit-actions';
import { BASEBALL_ERRORS } from '../league/baseball-errors';
import { LeagueContextService } from '../league/league-context.service';
import { toConflict } from '../league/to-conflict';
import { VenuesRepository } from './venues.repository';
import type { CreateVenueInput, UpdateVenueInput, VenueListFilter, VenueRecord } from './venues.types';

/** `entityType` of the audit log entries this service writes. */
export const VENUE_ENTITY_TYPE = 'venue';

/** Fields a PATCH may change, in the order `changedFields` lists them. */
const UPDATABLE_FIELDS = ['name', 'address', 'location', 'active'] as const;

const OBJECT_ID_PATTERN = /^[0-9a-f]{24}$/i;

/**
 * Business rules of the league's venues. It takes plain inputs, string ids and the caller's
 * `AuditContext`, returns plain records and throws `AppError` with a code.
 *
 * Every method takes the league of the route (`leagueId`, the organization) first and passes it to
 * every query, so a venue of another league is the same 404 as a missing one. Every write runs in one
 * transaction that first checks that the league exists (a super admin passes the route policy for any
 * id) and ends with its audit entry, which holds field names only, never values.
 *
 * PATCH audit rule: only the fields whose value really changes are written and listed in
 * `changedFields`; a PATCH that changes nothing writes and records nothing. When `active` changes the
 * entry is `venue.activated` / `venue.deactivated` (it wins over `venue.updated`) and still lists every
 * changed field; otherwise it is `venue.updated`. So one request is one entry.
 *
 * A venue is never deleted: it is deactivated (`active: false`).
 *
 * Errors: missing organization → 404 ORGANIZATION_NOT_FOUND; missing venue (or one of another league)
 * → 404 VENUE_NOT_FOUND; duplicate name → 409 VENUE_NAME_TAKEN; locking an inactive venue → 409
 * VENUE_INACTIVE.
 */
@Injectable()
export class VenuesService {
  constructor(
    private readonly repository: VenuesRepository,
    private readonly leagueContext: LeagueContextService,
    private readonly auditLog: AuditLogService,
    private readonly transactions: TransactionRunner,
  ) {}

  /** Creates an active venue and records `venue.created`. */
  async create(leagueId: string, input: CreateVenueInput, context: AuditContext): Promise<VenueRecord> {
    try {
      return await this.transactions.run(async (session) => {
        await this.leagueContext.assertLeagueExists(leagueId, session);
        const created = await this.repository.create({ ...input, leagueId }, session);
        const changedFields = [
          'name',
          ...(input.address === undefined ? [] : ['address']),
          ...(input.location === undefined ? [] : ['location']),
          'active',
        ];
        await this.record(BASEBALL_AUDIT_ACTIONS.VENUE_CREATED, leagueId, created.id, context, session, changedFields);
        return created;
      });
    } catch (error) {
      throw toConflict(error, BASEBALL_ERRORS.VENUE_NAME_TAKEN);
    }
  }

  /** One page of the league's venues ordered by name, optionally only the active or inactive ones. */
  async findPage(
    leagueId: string,
    filter: VenueListFilter,
    request: PageRequest,
  ): Promise<PaginatedResponse<VenueRecord>> {
    const { items, total } = await this.repository.findPage(leagueId, filter, request);
    return { items, total, page: request.page, limit: request.limit };
  }

  async findById(leagueId: string, id: string): Promise<VenueRecord> {
    const found = await this.repository.findById(leagueId, id);
    if (found === null) throw venueNotFound();
    return found;
  }

  /** The league's venues with these ids, for the modules that show a venue next to their records (games). */
  findByIds(leagueId: string, ids: readonly string[]): Promise<VenueRecord[]> {
    return this.repository.findByIds(leagueId, ids);
  }

  /**
   * Changes the given fields and records one entry (see the PATCH audit rule above). `active: false`
   * deactivates and `active: true` reactivates.
   */
  async update(leagueId: string, id: string, input: UpdateVenueInput, context: AuditContext): Promise<VenueRecord> {
    try {
      return await this.transactions.run(async (session) => {
        await this.leagueContext.assertLeagueExists(leagueId, session);
        const current = await this.repository.findById(leagueId, id, session);
        if (current === null) throw venueNotFound();
        const patch = changesOf(current, input);
        const changedFields = UPDATABLE_FIELDS.filter((field) => patch[field] !== undefined);
        if (changedFields.length === 0) return current;
        const updated = await this.repository.update(leagueId, current.id, patch, session);
        if (updated === null) throw venueNotFound();
        await this.record(actionOf(patch), leagueId, updated.id, context, session, changedFields);
        return updated;
      });
    } catch (error) {
      throw toConflict(error, BASEBALL_ERRORS.VENUE_NAME_TAKEN);
    }
  }

  /**
   * For the modules that write a reference to a venue (games), inside their transaction: increases the
   * venue's `revision` with `session`, so a concurrent deactivation of the venue conflicts with the
   * caller instead of both committing, and returns the venue. An invalid id, a missing venue or one of
   * another league → 404 VENUE_NOT_FOUND; an inactive one → 409 VENUE_INACTIVE (the caller's transaction
   * aborts, so the increase is not kept).
   */
  async lockActiveVenue(leagueId: string, venueId: string, session: ClientSession): Promise<VenueRecord> {
    if (!OBJECT_ID_PATTERN.test(venueId)) throw venueNotFound();
    const locked = await this.repository.bumpRevision(leagueId, venueId, session);
    if (locked === null) throw venueNotFound();
    if (!locked.active) throw new AppError(BASEBALL_ERRORS.VENUE_INACTIVE, HttpStatus.CONFLICT);
    return locked;
  }

  private async record(
    action: DomainAuditAction,
    leagueId: string,
    venueId: string,
    context: AuditContext,
    session: ClientSession,
    changedFields: readonly string[],
  ): Promise<void> {
    await this.auditLog.record(
      {
        action,
        ...auditContextFields(context),
        organizationId: leagueId,
        entityType: VENUE_ENTITY_TYPE,
        entityId: venueId,
        changedFields,
      },
      session,
    );
  }
}

/** True when both points are the same (two absent locations included). */
function sameLocation(stored: GeoLocation | undefined, next: GeoLocation | undefined): boolean {
  if (stored === undefined || next === undefined) return stored === next;
  return stored.latitude === next.latitude && stored.longitude === next.longitude;
}

/**
 * The part of `input` that changes `current`: a field equal to the stored value is dropped, and
 * removing (`null`) a field the venue does not have is no change either.
 */
function changesOf(current: VenueRecord, input: UpdateVenueInput): UpdateVenueInput {
  const addressChanges = input.address !== undefined && (input.address ?? undefined) !== current.address;
  const locationChanges = input.location !== undefined && !sameLocation(current.location, input.location ?? undefined);
  return {
    ...(input.name !== undefined && input.name !== current.name ? { name: input.name } : {}),
    ...(addressChanges ? { address: input.address } : {}),
    ...(locationChanges ? { location: input.location } : {}),
    ...(input.active !== undefined && input.active !== current.active ? { active: input.active } : {}),
  };
}

/** `venue.activated` / `venue.deactivated` when `active` changes, else `venue.updated`. */
function actionOf(patch: UpdateVenueInput): DomainAuditAction {
  if (patch.active === true) return BASEBALL_AUDIT_ACTIONS.VENUE_ACTIVATED;
  if (patch.active === false) return BASEBALL_AUDIT_ACTIONS.VENUE_DEACTIVATED;
  return BASEBALL_AUDIT_ACTIONS.VENUE_UPDATED;
}

function venueNotFound(): AppError {
  return new AppError(BASEBALL_ERRORS.VENUE_NOT_FOUND, HttpStatus.NOT_FOUND);
}
