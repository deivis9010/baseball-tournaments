import {
  type MyTeamResponse,
  type MyTeamTournament,
  TOURNAMENT_STATUSES,
  type TournamentStatus,
} from '@baseball-tournaments/contracts/baseball';
import { ApiProperty } from '@nestjs/swagger';
import { TeamColorsDto } from '../../teams/dto/team-colors.dto';
import type { MyTeamView } from '../team-managers.types';

/** OpenAPI description of `MyTeamTournament`: an open tournament the team is registered in. */
export class MyTeamTournamentDto implements MyTeamTournament {
  @ApiProperty({ example: '665f1c2e8a1b2c3d4e5f6a7f', description: 'Id of the team entry.' })
  readonly teamEntryId!: string;

  @ApiProperty({ example: '665f1c2e8a1b2c3d4e5f6a7b' })
  readonly tournamentId!: string;

  @ApiProperty()
  readonly name!: string;

  @ApiProperty({ enum: [TOURNAMENT_STATUSES.DRAFT, TOURNAMENT_STATUSES.ACTIVE] })
  readonly status!: TournamentStatus;

  @ApiProperty({ example: '2026-03-01', description: 'Date of the registration in the league time zone.' })
  readonly joinedOn!: string;
}

/** OpenAPI description of `MyTeamResponse`: a team the account manages and its open tournaments. */
export class MyTeamResponseDto implements MyTeamResponse {
  @ApiProperty({ example: '665f1c2e8a1b2c3d4e5f6a7e' })
  readonly id!: string;

  @ApiProperty()
  readonly name!: string;

  @ApiProperty({ example: 'fake-lions' })
  readonly slug!: string;

  @ApiProperty({ type: TeamColorsDto, description: 'Lowercase `#rrggbb`; `secondary` absent when none.' })
  readonly colors!: TeamColorsDto;

  @ApiProperty()
  readonly active!: boolean;

  @ApiProperty({ type: [MyTeamTournamentDto], description: 'Draft or active tournaments, sorted by name.' })
  readonly tournaments!: MyTeamTournamentDto[];
}

/** Builds the response field by field, so a field added to the view is not exposed by accident. */
export function toMyTeamResponse(view: MyTeamView): MyTeamResponse {
  return {
    id: view.id,
    name: view.name,
    slug: view.slug,
    colors: {
      primary: view.colors.primary,
      ...(view.colors.secondary === undefined ? {} : { secondary: view.colors.secondary }),
    },
    active: view.active,
    tournaments: view.tournaments.map((tournament) => ({
      teamEntryId: tournament.teamEntryId,
      tournamentId: tournament.tournamentId,
      name: tournament.name,
      status: tournament.status,
      joinedOn: tournament.joinedOn,
    })),
  };
}
