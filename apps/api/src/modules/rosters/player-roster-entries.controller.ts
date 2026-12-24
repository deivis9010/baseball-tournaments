import { LEAGUE_ROLES, type PlayerRosterHistoryItem } from '@baseball-tournaments/contracts/baseball';
import type { PaginatedResponse } from '@baseball-tournaments/contracts/core';
import { Controller, Get, Header, Param, Query } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiParam,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { ApiPaginatedResponse } from '../../common/decorators/api-paginated-response.decorator';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto';
import { ParseObjectIdPipe } from '../../common/pipes/parse-object-id.pipe';
import type { AuthenticatedUser } from '../../core/auth/authenticated-user';
import { OrganizationRoles } from '../../core/auth/decorators/access-policy.decorators';
import { CurrentOrganizationId, CurrentUser } from '../../core/auth/decorators/current-user.decorator';
import { PlayerRosterHistoryItemDto, toPlayerRosterHistoryItem } from './dto/roster-entry-response.dto';
import { RostersService } from './rosters.service';

/** Route of a player's roster history, under the global prefix. */
export const PLAYER_ROSTER_ENTRIES_ROUTE = 'organizations/:organizationId/players/:playerId/roster-entries';

/**
 * A player's roster history in the league under
 * `/api/organizations/:organizationId/players/:playerId/roster-entries`: every tournament and team the
 * player was proposed to, newest first. HTTP only. Board, scorers and managers read it
 * (`@OrganizationRoles`); the service narrows what each one sees (a manager only its own teams' entries,
 * nobody but the board an entry that hides its player). `Cache-Control: no-store`, like the roster.
 */
@ApiTags('rosters')
@ApiBearerAuth()
@ApiParam({ name: 'organizationId', description: 'ObjectId of the organization (league).' })
@ApiParam({ name: 'playerId', description: 'ObjectId of the player.' })
@ApiUnauthorizedResponse({ description: 'UNAUTHENTICATED: missing, invalid, expired or revoked access token.' })
@Controller(PLAYER_ROSTER_ENTRIES_ROUTE)
export class PlayerRosterEntriesController {
  constructor(private readonly rosters: RostersService) {}

  @Get()
  @OrganizationRoles(LEAGUE_ROLES.BOARD, LEAGUE_ROLES.SCORER, LEAGUE_ROLES.MANAGER)
  @Header('Cache-Control', 'no-store')
  @ApiPaginatedResponse(PlayerRosterHistoryItemDto)
  @ApiBadRequestResponse({ description: 'VALIDATION_FAILED: invalid query, organization or player id.' })
  @ApiForbiddenResponse({
    description: 'FORBIDDEN: no board, scorer or manager role in this organization. PASSWORD_CHANGE_REQUIRED.',
  })
  @ApiNotFoundResponse({ description: 'PLAYER_NOT_FOUND: no player with this id in this league.' })
  async findPage(
    @CurrentOrganizationId() organizationId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Param('playerId', ParseObjectIdPipe) playerId: string,
    @Query() query: PaginationQueryDto,
  ): Promise<PaginatedResponse<PlayerRosterHistoryItem>> {
    const page = await this.rosters.findPlayerHistory(organizationId, playerId, user, {
      page: query.page,
      limit: query.limit,
    });
    return { ...page, items: page.items.map(toPlayerRosterHistoryItem) };
  }
}
