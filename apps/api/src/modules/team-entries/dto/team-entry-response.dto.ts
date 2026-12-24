import {
  TEAM_ENTRY_STATUSES,
  type TeamEntryResponse,
  type TeamEntryStatus,
  type TeamEntryTeam,
} from '@baseball-tournaments/contracts/baseball';
import { ApiProperty } from '@nestjs/swagger';
import { TeamColorsDto } from '../../teams/dto/team-colors.dto';
import type { TeamEntryView } from '../team-entries.types';

/** OpenAPI description of `TeamEntryTeam`: what an entry shows of its team. */
export class TeamEntryTeamDto implements TeamEntryTeam {
  @ApiProperty({ example: '665f1c2e8a1b2c3d4e5f6a7e' })
  readonly id!: string;

  @ApiProperty()
  readonly name!: string;

  @ApiProperty({ example: 'fake-lions' })
  readonly slug!: string;

  @ApiProperty({ type: TeamColorsDto, description: 'Lowercase `#rrggbb`; `secondary` absent when none.' })
  readonly colors!: TeamColorsDto;
}

/** OpenAPI description of `TeamEntryResponse`: only public fields, dates as ISO 8601 strings in UTC. */
export class TeamEntryResponseDto implements TeamEntryResponse {
  @ApiProperty({ example: '665f1c2e8a1b2c3d4e5f6a7f' })
  readonly id!: string;

  @ApiProperty({ example: '665f1c2e8a1b2c3d4e5f6a70', description: 'The organization (league).' })
  readonly leagueId!: string;

  @ApiProperty({ example: '665f1c2e8a1b2c3d4e5f6a7b' })
  readonly tournamentId!: string;

  @ApiProperty({ example: '665f1c2e8a1b2c3d4e5f6a7e' })
  readonly teamId!: string;

  @ApiProperty({ example: '2026-03-01', description: 'Date of the registration in the league time zone.' })
  readonly joinedOn!: string;

  @ApiProperty({ enum: Object.values(TEAM_ENTRY_STATUSES) })
  readonly status!: TeamEntryStatus;

  @ApiProperty({ type: TeamEntryTeamDto })
  readonly team!: TeamEntryTeamDto;

  @ApiProperty({ format: 'date-time' })
  readonly createdAt!: string;

  @ApiProperty({ format: 'date-time' })
  readonly updatedAt!: string;
}

/** Builds the response field by field, so a field added to the view is not exposed by accident. */
export function toTeamEntryResponse(view: TeamEntryView): TeamEntryResponse {
  const { team } = view;
  return {
    id: view.id,
    leagueId: view.leagueId,
    tournamentId: view.tournamentId,
    teamId: view.teamId,
    joinedOn: view.joinedOn,
    status: view.status,
    team: {
      id: team.id,
      name: team.name,
      slug: team.slug,
      colors: {
        primary: team.colors.primary,
        ...(team.colors.secondary === undefined ? {} : { secondary: team.colors.secondary }),
      },
    },
    createdAt: view.createdAt.toISOString(),
    updatedAt: view.updatedAt.toISOString(),
  };
}
