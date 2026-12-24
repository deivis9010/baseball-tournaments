import {
  PLAYER_POSITIONS,
  type PlayerPosition,
  type PlayerRosterHistoryItem,
  type ProposedRosterEntryResponse,
  ROSTER_ENTRY_STATUSES,
  ROSTER_PLAYER_SOURCES,
  type RosterEntryPlayer,
  type RosterEntryResponse,
  type RosterEntryStatus,
  type RosterPlayerSource,
} from '@baseball-tournaments/contracts/baseball';
import { ApiProperty } from '@nestjs/swagger';
import type { PlayerRosterHistoryView, ProposedRosterEntryView, RosterEntryView } from '../rosters.types';

/** OpenAPI description of `RosterEntryPlayer`: never the CURP, only whether there is one. */
export class RosterEntryPlayerDto implements RosterEntryPlayer {
  @ApiProperty({ example: '665f1c2e8a1b2c3d4e5f6a7b' })
  readonly id!: string;

  @ApiProperty()
  readonly firstName!: string;

  @ApiProperty()
  readonly lastName!: string;

  @ApiProperty()
  readonly hasCurp!: boolean;
}

/** OpenAPI description of `RosterEntryResponse`: only public fields, dates as ISO 8601 strings in UTC. */
export class RosterEntryResponseDto implements RosterEntryResponse {
  @ApiProperty({ example: '665f1c2e8a1b2c3d4e5f6a80' })
  readonly id!: string;

  @ApiProperty({ description: 'The organization (league).' })
  readonly leagueId!: string;

  @ApiProperty()
  readonly tournamentId!: string;

  @ApiProperty()
  readonly teamEntryId!: string;

  @ApiProperty()
  readonly teamId!: string;

  @ApiProperty({
    type: String,
    nullable: true,
    description: 'null when the caller may not know the player (linked by CURP, not yet approved, not the board).',
  })
  readonly playerId!: string | null;

  @ApiProperty({ type: RosterEntryPlayerDto, nullable: true, description: 'null together with `playerId`.' })
  readonly player!: RosterEntryPlayerDto | null;

  @ApiProperty({ description: 'The player is the league player who already had the CURP typed for a new one.' })
  readonly linkedByCurp!: boolean;

  @ApiProperty({ minimum: 0, maximum: 99 })
  readonly number!: number;

  @ApiProperty({ enum: Object.values(PLAYER_POSITIONS), isArray: true })
  readonly positions!: PlayerPosition[];

  @ApiProperty({ enum: Object.values(ROSTER_ENTRY_STATUSES) })
  readonly status!: RosterEntryStatus;

  @ApiProperty()
  readonly active!: boolean;

  @ApiProperty({ format: 'date-time' })
  readonly proposedAt!: string;

  @ApiProperty({ type: String, format: 'date-time', nullable: true, description: 'When the board decided.' })
  readonly resolvedAt!: string | null;

  @ApiProperty({ type: String, nullable: true, description: 'Why the board rejected it, for the team.' })
  readonly rejectionReason!: string | null;

  @ApiProperty({ type: String, nullable: true, description: 'Why the board or the manager released it, for the team.' })
  readonly releaseReason!: string | null;

  @ApiProperty({
    type: String,
    format: 'date',
    nullable: true,
    description:
      'League date (America/Merida) of the approval; null before it and on entries approved before it was stored.',
  })
  readonly from!: string | null;

  @ApiProperty({ type: String, format: 'date', nullable: true, description: 'League date of the release.' })
  readonly to!: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    description: 'Why the board approved it without a CURP. Only the board receives it.',
  })
  readonly curpExceptionReason!: string | null;

  @ApiProperty({ type: 'integer', minimum: 1, description: 'Send it back with a decision.' })
  readonly revision!: number;

  @ApiProperty({ format: 'date-time' })
  readonly createdAt!: string;

  @ApiProperty({ format: 'date-time' })
  readonly updatedAt!: string;
}

/** A tournament or team of a history item: its id and name. */
export class RosterHistoryRefDto {
  @ApiProperty({ example: '665f1c2e8a1b2c3d4e5f6a7c' })
  readonly id!: string;

  @ApiProperty()
  readonly name!: string;
}

/** OpenAPI description of `PlayerRosterHistoryItem`. */
export class PlayerRosterHistoryItemDto extends RosterEntryResponseDto implements PlayerRosterHistoryItem {
  @ApiProperty({ type: RosterHistoryRefDto })
  readonly tournament!: RosterHistoryRefDto;

  @ApiProperty({ type: RosterHistoryRefDto })
  readonly team!: RosterHistoryRefDto;
}

/** OpenAPI description of `ProposedRosterEntryResponse`. */
export class ProposedRosterEntryResponseDto extends RosterEntryResponseDto implements ProposedRosterEntryResponse {
  @ApiProperty({ enum: Object.values(ROSTER_PLAYER_SOURCES) })
  readonly playerSource!: RosterPlayerSource;
}

/** Builds the response field by field, so a field added to the view (`proposedBy`) is not exposed by accident. */
export function toRosterEntryResponse(view: RosterEntryView): RosterEntryResponse {
  return {
    id: view.id,
    leagueId: view.leagueId,
    tournamentId: view.tournamentId,
    teamEntryId: view.teamEntryId,
    teamId: view.teamId,
    playerId: view.playerId,
    player:
      view.player === null
        ? null
        : {
            id: view.player.id,
            firstName: view.player.firstName,
            lastName: view.player.lastName,
            hasCurp: view.player.hasCurp,
          },
    linkedByCurp: view.linkedByCurp,
    number: view.number,
    positions: [...view.positions],
    status: view.status,
    active: view.active,
    proposedAt: view.proposedAt.toISOString(),
    resolvedAt: view.resolvedAt === undefined ? null : view.resolvedAt.toISOString(),
    rejectionReason: view.status === ROSTER_ENTRY_STATUSES.REJECTED ? (view.reason ?? null) : null,
    releaseReason: view.status === ROSTER_ENTRY_STATUSES.RELEASED ? (view.reason ?? null) : null,
    from: view.from ?? null,
    to: view.to ?? null,
    curpExceptionReason: view.curpExceptionReason ?? null,
    revision: view.revision,
    createdAt: view.createdAt.toISOString(),
    updatedAt: view.updatedAt.toISOString(),
  };
}

export function toPlayerRosterHistoryItem(view: PlayerRosterHistoryView): PlayerRosterHistoryItem {
  return {
    ...toRosterEntryResponse(view),
    tournament: { id: view.tournament.id, name: view.tournament.name },
    team: { id: view.team.id, name: view.team.name },
  };
}

export function toProposedRosterEntryResponse(view: ProposedRosterEntryView): ProposedRosterEntryResponse {
  return { ...toRosterEntryResponse(view), playerSource: view.playerSource };
}
