import type { PlayerResponse } from '@baseball-tournaments/contracts/baseball';
import type { PaginatedResponse } from '@baseball-tournaments/contracts/core';
import { Body, Controller, Get, Param, Patch, Post, Query, Req } from '@nestjs/common';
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
import { CreatePlayerDto, toCreatePlayerInput } from './dto/create-player.dto';
import { ListPlayersQueryDto } from './dto/list-players-query.dto';
import { toUpdatePlayerInput, UpdatePlayerDto } from './dto/update-player.dto';
import { toPlayerResponse, PlayerResponseDto } from './dto/player-response.dto';
import { PlayersService } from './players.service';

/** Route of the resource, under the global prefix: `/api/organizations/:organizationId/players`. */
export const PLAYERS_ROUTE = 'organizations/:organizationId/players';

const VALIDATION_FAILED = 'VALIDATION_FAILED: invalid body, query, organization id or id (`details.fields`).';
const NOT_FOUND = 'PLAYER_NOT_FOUND: no player with this id in this league.';
const WRITE_NOT_FOUND = `${NOT_FOUND} ORGANIZATION_NOT_FOUND: no organization with this id.`;
const CONFLICT = 'PLAYER_REVISION_CONFLICT: the player changed after the `revision` sent.';
const UNAUTHENTICATED = 'UNAUTHENTICATED: missing, invalid, expired or revoked access token.';
const READ_FORBIDDEN = 'FORBIDDEN: not a member of this organization. PASSWORD_CHANGE_REQUIRED: change it first.';
const WRITE_FORBIDDEN = 'FORBIDDEN: no admin role in this organization. PASSWORD_CHANGE_REQUIRED: change it first.';

/**
 * The league's players under `/api/organizations/:organizationId/players`. HTTP only: it maps each DTO to
 * the service input, passes the caller as the audit actor and maps records to responses. Members read
 * (`@OrganizationMember()`), the board writes (`@OrganizationAdmin()`); a super admin passes both. The
 * service filters every query by the route's organization. There is no DELETE, so it answers 404
 * ROUTE_NOT_FOUND like any unknown route.
 */
@ApiTags('players')
@ApiBearerAuth()
@ApiParam({ name: 'organizationId', description: 'ObjectId of the organization (league).' })
@ApiUnauthorizedResponse({ description: UNAUTHENTICATED })
@Controller(PLAYERS_ROUTE)
export class PlayersController {
  constructor(private readonly players: PlayersService) {}

  @Post()
  @OrganizationAdmin()
  @ApiCreatedResponse({
    type: PlayerResponseDto,
    description: 'The player starts at revision 1. Two players may share a name.',
  })
  @ApiBadRequestResponse({ description: VALIDATION_FAILED })
  @ApiForbiddenResponse({ description: WRITE_FORBIDDEN })
  @ApiNotFoundResponse({ description: 'ORGANIZATION_NOT_FOUND: no organization with this id.' })
  async create(
    @CurrentOrganizationId() organizationId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreatePlayerDto,
    @Req() req: AuthRequest,
  ): Promise<PlayerResponse> {
    const created = await this.players.create(organizationId, toCreatePlayerInput(dto), auditContextOf(user, req));
    return toPlayerResponse(created);
  }

  @Get()
  @OrganizationMember()
  @ApiPaginatedResponse(PlayerResponseDto)
  @ApiBadRequestResponse({ description: VALIDATION_FAILED })
  @ApiForbiddenResponse({ description: READ_FORBIDDEN })
  async findPage(
    @CurrentOrganizationId() organizationId: string,
    @Query() query: ListPlayersQueryDto,
  ): Promise<PaginatedResponse<PlayerResponse>> {
    const page = await this.players.findPage(organizationId, query.q === undefined ? {} : { search: query.q }, {
      page: query.page,
      limit: query.limit,
    });
    return { ...page, items: page.items.map(toPlayerResponse) };
  }

  @Get(':id')
  @OrganizationMember()
  @ApiParam({ name: 'id', description: 'ObjectId of the player.' })
  @ApiOkResponse({ type: PlayerResponseDto })
  @ApiBadRequestResponse({ description: VALIDATION_FAILED })
  @ApiForbiddenResponse({ description: READ_FORBIDDEN })
  @ApiNotFoundResponse({ description: NOT_FOUND })
  async findById(
    @CurrentOrganizationId() organizationId: string,
    @Param('id', ParseObjectIdPipe) id: string,
  ): Promise<PlayerResponse> {
    return toPlayerResponse(await this.players.findById(organizationId, id));
  }

  @Patch(':id')
  @OrganizationAdmin()
  @ApiParam({ name: 'id', description: 'ObjectId of the player.' })
  @ApiOkResponse({ type: PlayerResponseDto })
  @ApiBadRequestResponse({ description: `${VALIDATION_FAILED} A body without fields → \`atLeastOneField\`.` })
  @ApiForbiddenResponse({ description: WRITE_FORBIDDEN })
  @ApiNotFoundResponse({ description: WRITE_NOT_FOUND })
  @ApiConflictResponse({ description: CONFLICT })
  async update(
    @CurrentOrganizationId() organizationId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseObjectIdPipe) id: string,
    @Body() dto: UpdatePlayerDto,
    @Req() req: AuthRequest,
  ): Promise<PlayerResponse> {
    const updated = await this.players.update(organizationId, id, toUpdatePlayerInput(dto), auditContextOf(user, req));
    return toPlayerResponse(updated);
  }
}
