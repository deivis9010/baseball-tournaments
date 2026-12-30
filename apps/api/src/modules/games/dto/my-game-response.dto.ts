import {
  leagueDateTimeOf,
  MY_GAME_STATUSES,
  type MyGameResponse,
  type MyGameStatus,
  type MyGameTournament,
} from '@baseball-tournaments/contracts/baseball';
import { ApiProperty } from '@nestjs/swagger';
import type { MyGameView } from '../games.types';
import { GameSideDto, GameVenueDto, toGameSide } from './game-response.dto';

/** OpenAPI description of `MyGameTournament`. */
export class MyGameTournamentDto implements MyGameTournament {
  @ApiProperty({ example: '665f1c2e8a1b2c3d4e5f6a7b' })
  readonly id!: string;

  @ApiProperty({ example: 'Fake Aluminum Cup' })
  readonly name!: string;
}

/** OpenAPI description of `MyGameResponse`: what the scorer needs to find a game, nothing of other people. */
export class MyGameResponseDto implements MyGameResponse {
  @ApiProperty({ example: '665f1c2e8a1b2c3d4e5f6a90' })
  readonly id!: string;

  @ApiProperty({ type: MyGameTournamentDto })
  readonly tournament!: MyGameTournamentDto;

  @ApiProperty({ enum: MY_GAME_STATUSES })
  readonly status!: MyGameStatus;

  @ApiProperty({ example: 1, description: 'The revision of the game, for the capture to send back.' })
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
}

/** Builds the response field by field, so a field added to the view is not exposed by accident. */
export function toMyGameResponse(view: MyGameView): MyGameResponse {
  const { date, time } = leagueDateTimeOf(view.startsAt);
  return {
    id: view.id,
    tournament: { id: view.tournament.id, name: view.tournament.name },
    status: view.status,
    revision: view.revision,
    startsAt: view.startsAt.toISOString(),
    startDate: date,
    startTime: time,
    venue: { id: view.venue.id, name: view.venue.name },
    home: toGameSide(view.home),
    away: toGameSide(view.away),
  };
}
