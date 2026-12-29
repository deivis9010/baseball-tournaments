import type { GameResponse } from '@baseball-tournaments/contracts/baseball';
import type { PaginatedResponse } from '@baseball-tournaments/contracts/core';
import { Body, Controller, Get, Param, Post, Query, Req } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiParam,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { ApiPaginatedResponse } from '../../common/decorators/api-paginated-response.decorator';
import { ParseObjectIdPipe } from '../../common/pipes/parse-object-id.pipe';
import type { AuthenticatedUser } from '../../core/auth/authenticated-user';
import { OrganizationAdmin, OrganizationMember } from '../../core/auth/decorators/access-policy.decorators';
import { CurrentOrganizationId, CurrentUser } from '../../core/auth/decorators/current-user.decorator';
import { type AuthRequest, auditContextOf } from '../../core/auth/request-context';
import { CreateGameDto, toCreateGameInput } from './dto/create-game.dto';
import { GameResponseDto, toGameResponse } from './dto/game-response.dto';
import { ListGamesQueryDto, toGameListFilter } from './dto/list-games-query.dto';
import { GamesService } from './games.service';

/** Route of the resource, under the global prefix. */
export const GAMES_ROUTE = 'organizations/:organizationId/tournaments/:tournamentId/games';

const VALIDATION_FAILED =
  'VALIDATION_FAILED: invalid body, query, organization id, tournament id or id (`details.fields`).';
const TOURNAMENT_NOT_FOUND = 'TOURNAMENT_NOT_FOUND: no tournament with this id in this league.';
const UNAUTHENTICATED = 'UNAUTHENTICATED: missing, invalid, expired or revoked access token.';
const READ_FORBIDDEN = 'FORBIDDEN: not a member of this organization. PASSWORD_CHANGE_REQUIRED: change it first.';
const WRITE_FORBIDDEN = 'FORBIDDEN: no admin role in this organization. PASSWORD_CHANGE_REQUIRED: change it first.';

/**
 * The games of a tournament under `/api/organizations/:organizationId/tournaments/:tournamentId/games`.
 * HTTP only: it maps the DTO to the service input, passes the caller as the audit actor and maps views
 * to responses. Members read (`@OrganizationMember()`), the board schedules (`@OrganizationAdmin()`); a
 * super admin passes both. The service filters every query by the route's organization and tournament.
 */
@ApiTags('games')
@ApiBearerAuth()
@ApiParam({ name: 'organizationId', description: 'ObjectId of the organization (league).' })
@ApiParam({ name: 'tournamentId', description: 'ObjectId of the tournament.' })
@ApiUnauthorizedResponse({ description: UNAUTHENTICATED })
@Controller(GAMES_ROUTE)
export class GamesController {
  constructor(private readonly games: GamesService) {}

  @Post()
  @OrganizationAdmin()
  @ApiCreatedResponse({ type: GameResponseDto, description: 'The game starts scheduled, at revision 1.' })
  @ApiBadRequestResponse({
    description:
      `${VALIDATION_FAILED} A date that does not exist → \`startDate\`. ` +
      'GAME_TEAMS_SAME: home and away are the same entry. ' +
      "GAME_DATE_OUTSIDE_TOURNAMENT: the date is outside the tournament's dates.",
  })
  @ApiForbiddenResponse({ description: WRITE_FORBIDDEN })
  @ApiNotFoundResponse({
    description:
      `${TOURNAMENT_NOT_FOUND} TEAM_ENTRY_NOT_FOUND: no such entry in this tournament. ` +
      'VENUE_NOT_FOUND: no venue with this id in this league. ORGANIZATION_NOT_FOUND.',
  })
  @ApiConflictResponse({
    description:
      'TOURNAMENT_CLOSED: the tournament is finished or cancelled. VENUE_INACTIVE: the venue is deactivated. ' +
      'GAME_TEAM_BUSY: either team plays another scheduled game of the tournament less than ' +
      'GAME_MIN_GAP_MINUTES (120) away. GAME_VENUE_BUSY: the venue has another scheduled game of the league ' +
      'that close. Both send `details.gameId` and `details.tournamentId` of the clashing game; ' +
      'GAME_VENUE_BUSY from the unique index of the same venue and start sends no `details`.',
  })
  async create(
    @CurrentOrganizationId() organizationId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Param('tournamentId', ParseObjectIdPipe) tournamentId: string,
    @Body() dto: CreateGameDto,
    @Req() req: AuthRequest,
  ): Promise<GameResponse> {
    const created = await this.games.create(
      organizationId,
      tournamentId,
      toCreateGameInput(dto),
      auditContextOf(user, req),
    );
    return toGameResponse(created);
  }

  @Get()
  @OrganizationMember()
  @ApiPaginatedResponse(GameResponseDto)
  @ApiBadRequestResponse({ description: VALIDATION_FAILED })
  @ApiForbiddenResponse({ description: READ_FORBIDDEN })
  @ApiNotFoundResponse({ description: TOURNAMENT_NOT_FOUND })
  async findPage(
    @CurrentOrganizationId() organizationId: string,
    @Param('tournamentId', ParseObjectIdPipe) tournamentId: string,
    @Query() query: ListGamesQueryDto,
  ): Promise<PaginatedResponse<GameResponse>> {
    const page = await this.games.findPage(organizationId, tournamentId, toGameListFilter(query), {
      page: query.page,
      limit: query.limit,
    });
    return { ...page, items: page.items.map(toGameResponse) };
  }

  @Get(':id')
  @OrganizationMember()
  @ApiParam({ name: 'id', description: 'ObjectId of the game.' })
  @ApiOkResponse({ type: GameResponseDto })
  @ApiBadRequestResponse({ description: VALIDATION_FAILED })
  @ApiForbiddenResponse({ description: READ_FORBIDDEN })
  @ApiNotFoundResponse({
    description: `${TOURNAMENT_NOT_FOUND} GAME_NOT_FOUND: no game with this id in this tournament.`,
  })
  async findById(
    @CurrentOrganizationId() organizationId: string,
    @Param('tournamentId', ParseObjectIdPipe) tournamentId: string,
    @Param('id', ParseObjectIdPipe) id: string,
  ): Promise<GameResponse> {
    return toGameResponse(await this.games.findById(organizationId, tournamentId, id));
  }
}
