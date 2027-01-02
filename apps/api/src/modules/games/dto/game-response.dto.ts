import {
  GAME_CHANGE_FIELDS,
  GAME_STATUSES,
  type GameChange,
  type GameChangeField,
  type GameResponse,
  type GameSide,
  type GameStatus,
  type GameUmpire,
  type GameVenue,
  GAME_RESULT_TYPES,
  type GameResultTiebreak,
  type GameResultType,
  leagueDateTimeOf,
  type PublishedGameResult,
  type ScorerResponse,
} from '@baseball-tournaments/contracts/baseball';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { TeamEntryTeamDto } from '../../team-entries/dto/team-entry-response.dto';
import type { GameChangeRecord, GamePublishedResultRecord, GameSideView, GameView } from '../games.types';

/** OpenAPI description of `GameChange`: one change of one field, without who made it. */
export class GameChangeDto implements GameChange {
  @ApiProperty({ format: 'date-time', example: '2027-03-01T18:30:00.000Z' })
  readonly at!: string;

  @ApiProperty({ enum: Object.values(GAME_CHANGE_FIELDS) })
  readonly field!: GameChangeField;

  @ApiProperty({
    example: '2027-03-07T16:00:00.000Z',
    description: 'Previous value: an ISO 8601 instant in UTC for `startsAt`, an id for the others.',
  })
  readonly from!: string;

  @ApiProperty({ example: '2027-03-07T18:00:00.000Z', description: 'New value, the same format as `from`.' })
  readonly to!: string;

  @ApiProperty({ example: 'Fake reason: field maintenance' })
  readonly reason!: string;
}

/** OpenAPI description of `GameVenue`. */
export class GameVenueDto implements GameVenue {
  @ApiProperty({ example: '665f1c2e8a1b2c3d4e5f6a81' })
  readonly id!: string;

  @ApiProperty()
  readonly name!: string;
}

/** OpenAPI description of `GameUmpire`. */
export class GameUmpireDto implements GameUmpire {
  @ApiProperty({ example: '665f1c2e8a1b2c3d4e5f6a82' })
  readonly id!: string;

  @ApiProperty({ example: 'Fake Umpire Uno' })
  readonly name!: string;
}

/** OpenAPI description of `ScorerResponse`: the account of a scorer, for the board only. */
export class ScorerDto implements ScorerResponse {
  @ApiProperty({ example: '665f1c2e8a1b2c3d4e5f6a83' })
  readonly userId!: string;

  @ApiPropertyOptional({ example: 'Fake Scorer Uno' })
  readonly displayName?: string;

  @ApiProperty({ example: 'fake.scorer@example.test' })
  readonly email!: string;
}

/** OpenAPI description of `GameSide`: the team entry and its team. */
export class GameSideDto implements GameSide {
  @ApiProperty({ example: '665f1c2e8a1b2c3d4e5f6a7f' })
  readonly entryId!: string;

  @ApiProperty({ type: TeamEntryTeamDto })
  readonly team!: TeamEntryTeamDto;
}

/** OpenAPI description of `GameResultTiebreak` on a published game. */
export class PublishedGameTiebreakDto implements GameResultTiebreak {
  @ApiProperty({ enum: ['coinToss'] })
  readonly method!: 'coinToss';

  @ApiProperty({ example: '665f1c2e8a1b2c3d4e5f6a7f', description: 'The team entry that won the coin toss.' })
  readonly winnerEntryId!: string;
}

/** OpenAPI description of `PublishedGameResult`: what every member sees of a published game. */
export class PublishedGameResultDto implements PublishedGameResult {
  @ApiProperty({ example: 5 })
  readonly homeRuns!: number;

  @ApiProperty({ example: 3 })
  readonly awayRuns!: number;

  @ApiProperty({ example: 7 })
  readonly inningsPlayed!: number;

  @ApiProperty({ enum: Object.values(GAME_RESULT_TYPES) })
  readonly type!: GameResultType;

  @ApiProperty({ example: '665f1c2e8a1b2c3d4e5f6a7f', description: 'The team entry that won.' })
  readonly winnerEntryId!: string;

  @ApiPropertyOptional({ type: PublishedGameTiebreakDto, description: 'How a tie was decided.' })
  readonly tiebreak?: PublishedGameTiebreakDto;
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

  @ApiProperty({
    type: [GameUmpireDto],
    description: 'Distinct umpires with their names, without positions, in the order assigned. Empty until assigned.',
  })
  readonly umpires!: GameUmpireDto[];

  @ApiPropertyOptional({
    type: ScorerDto,
    description:
      'The assigned scorer, only for the board and a super admin; absent for other members and when none ' +
      'is assigned. A scorer whose membership was removed later stays until the board changes it.',
  })
  readonly scorer?: ScorerDto;

  @ApiProperty({
    type: [GameChangeDto],
    description: 'Changes of the start, venue and teams, oldest first; the items of one edit share `at`.',
  })
  readonly changeHistory!: GameChangeDto[];

  @ApiPropertyOptional({
    type: PublishedGameResultDto,
    description: 'The published result, for every member; absent until the board publishes it.',
  })
  readonly result?: PublishedGameResultDto;

  @ApiProperty({ format: 'date-time' })
  readonly createdAt!: string;

  @ApiProperty({ format: 'date-time' })
  readonly updatedAt!: string;
}

/** One side of a game, field by field; shared with the scorer's "my games". */
export function toGameSide(side: GameSideView): GameSide {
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

/** A history item without its `actorId`, which is stored but never returned. */
function toGameChange(change: GameChangeRecord): GameChange {
  return {
    at: change.at.toISOString(),
    field: change.field,
    from: change.from,
    to: change.to,
    reason: change.reason,
  };
}

/** The public part of a published result: never which version or when (internal). */
function toPublishedResult(result: GamePublishedResultRecord): PublishedGameResult {
  return {
    homeRuns: result.homeRuns,
    awayRuns: result.awayRuns,
    inningsPlayed: result.inningsPlayed,
    type: result.type,
    winnerEntryId: result.winnerEntryId,
    ...(result.tiebreak === undefined
      ? {}
      : { tiebreak: { method: result.tiebreak.method, winnerEntryId: result.tiebreak.winnerEntryId } }),
  };
}

/** Who reads the response: only the board (organization admin) and a super admin see the scorer. */
export interface GameResponseAudience {
  readonly seesScorer: boolean;
}

/**
 * Builds the response field by field, so a field added to the view is not exposed by accident. The
 * scorer (an account with its email) is only in the response of an audience that `seesScorer`.
 */
export function toGameResponse(view: GameView, audience: GameResponseAudience): GameResponse {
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
    umpires: view.umpires.map((umpire) => ({ id: umpire.id, name: umpire.name })),
    ...(audience.seesScorer && view.scorer !== undefined
      ? {
          scorer: {
            userId: view.scorer.userId,
            ...(view.scorer.displayName === undefined ? {} : { displayName: view.scorer.displayName }),
            email: view.scorer.email,
          },
        }
      : {}),
    changeHistory: view.changeHistory.map(toGameChange),
    ...(view.result === undefined ? {} : { result: toPublishedResult(view.result) }),
    createdAt: view.createdAt.toISOString(),
    updatedAt: view.updatedAt.toISOString(),
  };
}
