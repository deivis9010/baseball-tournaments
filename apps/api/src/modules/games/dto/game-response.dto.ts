import {
  GAME_STATUSES,
  type GameResponse,
  type GameSide,
  type GameStatus,
  type GameVenue,
  leagueDateTimeOf,
} from '@baseball-tournaments/contracts/baseball';
import { ApiProperty } from '@nestjs/swagger';
import { TeamEntryTeamDto } from '../../team-entries/dto/team-entry-response.dto';
import type { GameSideView, GameView } from '../games.types';

/** OpenAPI description of `GameVenue`. */
export class GameVenueDto implements GameVenue {
  @ApiProperty({ example: '665f1c2e8a1b2c3d4e5f6a81' })
  readonly id!: string;

  @ApiProperty()
  readonly name!: string;
}

/** OpenAPI description of `GameSide`: the team entry and its team. */
export class GameSideDto implements GameSide {
  @ApiProperty({ example: '665f1c2e8a1b2c3d4e5f6a7f' })
  readonly entryId!: string;

  @ApiProperty({ type: TeamEntryTeamDto })
  readonly team!: TeamEntryTeamDto;
}

/** OpenAPI description of `GameResponse`: only public fields, instants as ISO 8601 strings in UTC. */
export class GameResponseDto implements GameResponse {
  @ApiProperty({ example: '665f1c2e8a1b2c3d4e5f6a90' })
  readonly id!: string;

  @ApiProperty({ example: '665f1c2e8a1b2c3d4e5f6a70', description: 'The organization (league).' })
  readonly leagueId!: string;

  @ApiProperty({ example: '665f1c2e8a1b2c3d4e5f6a7b' })
  readonly tournamentId!: string;

  @ApiProperty({ enum: Object.values(GAME_STATUSES) })
  readonly status!: GameStatus;

  @ApiProperty({ example: 1, description: 'Grows by one with every change; a change sends back the one it read.' })
  readonly revision!: number;

  @ApiProperty({ format: 'date-time', example: '2027-03-07T16:00:00.000Z' })
  readonly startsAt!: string;

  @ApiProperty({ format: 'date', example: '2027-03-07', description: 'startsAt on the league wall clock.' })
  readonly startDate!: string;

  @ApiProperty({ example: '10:00', description: 'startsAt on the league wall clock, 24-hour `HH:mm`.' })
  readonly startTime!: string;

  @ApiProperty({ type: GameVenueDto })
  readonly venue!: GameVenueDto;

  @ApiProperty({ type: GameSideDto })
  readonly home!: GameSideDto;

  @ApiProperty({ type: GameSideDto })
  readonly away!: GameSideDto;

  @ApiProperty({ type: [String], description: 'Distinct umpire ids, without positions. Empty until assigned.' })
  readonly umpires!: string[];

  @ApiProperty({ type: [Object], description: 'Schedule changes, oldest first. Empty for now.' })
  readonly changeHistory!: [];

  @ApiProperty({ format: 'date-time' })
  readonly createdAt!: string;

  @ApiProperty({ format: 'date-time' })
  readonly updatedAt!: string;
}

function toGameSide(side: GameSideView): GameSide {
  const { team } = side;
  return {
    entryId: side.entryId,
    team: {
      id: team.id,
      name: team.name,
      slug: team.slug,
      colors: {
        primary: team.colors.primary,
        ...(team.colors.secondary === undefined ? {} : { secondary: team.colors.secondary }),
      },
    },
  };
}

/** Builds the response field by field, so a field added to the view is not exposed by accident. */
export function toGameResponse(view: GameView): GameResponse {
  const { date, time } = leagueDateTimeOf(view.startsAt);
  return {
    id: view.id,
    leagueId: view.leagueId,
    tournamentId: view.tournamentId,
    status: view.status,
    revision: view.revision,
    startsAt: view.startsAt.toISOString(),
    startDate: date,
    startTime: time,
    venue: { id: view.venue.id, name: view.venue.name },
    home: toGameSide(view.home),
    away: toGameSide(view.away),
    umpires: [...view.umpires],
    changeHistory: [],
    createdAt: view.createdAt.toISOString(),
    updatedAt: view.updatedAt.toISOString(),
  };
}
