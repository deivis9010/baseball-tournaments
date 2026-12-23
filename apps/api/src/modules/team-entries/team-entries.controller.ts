import type { TeamEntryResponse } from '@baseball-tournaments/contracts/baseball';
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
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto';
import { ParseObjectIdPipe } from '../../common/pipes/parse-object-id.pipe';
import type { AuthenticatedUser } from '../../core/auth/authenticated-user';
import { OrganizationAdmin, OrganizationMember } from '../../core/auth/decorators/access-policy.decorators';
import { CurrentOrganizationId, CurrentUser } from '../../core/auth/decorators/current-user.decorator';
import { type AuthRequest, auditContextOf } from '../../core/auth/request-context';
import { CreateTeamEntryDto, toCreateTeamEntryInput } from './dto/create-team-entry.dto';
import { TeamEntryResponseDto, toTeamEntryResponse } from './dto/team-entry-response.dto';
import { TeamEntriesService } from './team-entries.service';

/** Route of the resource, under the global prefix. */
export const TEAM_ENTRIES_ROUTE = 'organizations/:organizationId/tournaments/:tournamentId/team-entries';

const VALIDATION_FAILED =
  'VALIDATION_FAILED: invalid body, query, organization id, tournament id or id (`details.fields`).';
const TOURNAMENT_NOT_FOUND = 'TOURNAMENT_NOT_FOUND: no tournament with this id in this league.';
const UNAUTHENTICATED = 'UNAUTHENTICATED: missing, invalid, expired or revoked access token.';
const READ_FORBIDDEN = 'FORBIDDEN: not a member of this organization. PASSWORD_CHANGE_REQUIRED: change it first.';
const WRITE_FORBIDDEN = 'FORBIDDEN: no admin role in this organization. PASSWORD_CHANGE_REQUIRED: change it first.';

/**
 * The teams registered in a tournament under
 * `/api/organizations/:organizationId/tournaments/:tournamentId/team-entries`. HTTP only: it maps the DTO
 * to the service input, passes the caller as the audit actor and maps views to responses. Members read
 * (`@OrganizationMember()`), the board registers (`@OrganizationAdmin()`); a super admin passes both. The
 * service filters every query by the route's organization and tournament. There is no withdrawal yet,
 * so DELETE and PATCH answer 404 ROUTE_NOT_FOUND like any unknown route.
 */
@ApiTags('team-entries')
@ApiBearerAuth()
@ApiParam({ name: 'organizationId', description: 'ObjectId of the organization (league).' })
@ApiParam({ name: 'tournamentId', description: 'ObjectId of the tournament.' })
@ApiUnauthorizedResponse({ description: UNAUTHENTICATED })
@Controller(TEAM_ENTRIES_ROUTE)
export class TeamEntriesController {
  constructor(private readonly entries: TeamEntriesService) {}

  @Post()
  @OrganizationAdmin()
  @ApiCreatedResponse({ type: TeamEntryResponseDto, description: 'The entry starts active, joined today.' })
  @ApiBadRequestResponse({ description: VALIDATION_FAILED })
  @ApiForbiddenResponse({ description: WRITE_FORBIDDEN })
  @ApiNotFoundResponse({
    description: `${TOURNAMENT_NOT_FOUND} TEAM_NOT_FOUND: no team with this id in this league. ORGANIZATION_NOT_FOUND.`,
  })
  @ApiConflictResponse({
    description:
      'TOURNAMENT_CLOSED: the tournament is finished or cancelled. TEAM_INACTIVE: the team is deactivated. ' +
      'TEAM_ENTRY_EXISTS: the team is already registered in this tournament.',
  })
  async create(
    @CurrentOrganizationId() organizationId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Param('tournamentId', ParseObjectIdPipe) tournamentId: string,
    @Body() dto: CreateTeamEntryDto,
    @Req() req: AuthRequest,
  ): Promise<TeamEntryResponse> {
    const created = await this.entries.create(
      organizationId,
      tournamentId,
      toCreateTeamEntryInput(dto),
      auditContextOf(user, req),
    );
    return toTeamEntryResponse(created);
  }

  @Get()
  @OrganizationMember()
  @ApiPaginatedResponse(TeamEntryResponseDto)
  @ApiBadRequestResponse({ description: VALIDATION_FAILED })
  @ApiForbiddenResponse({ description: READ_FORBIDDEN })
  @ApiNotFoundResponse({ description: TOURNAMENT_NOT_FOUND })
  async findPage(
    @CurrentOrganizationId() organizationId: string,
    @Param('tournamentId', ParseObjectIdPipe) tournamentId: string,
    @Query() query: PaginationQueryDto,
  ): Promise<PaginatedResponse<TeamEntryResponse>> {
    const page = await this.entries.findPage(organizationId, tournamentId, { page: query.page, limit: query.limit });
    return { ...page, items: page.items.map(toTeamEntryResponse) };
  }

  @Get(':id')
  @OrganizationMember()
  @ApiParam({ name: 'id', description: 'ObjectId of the team entry.' })
  @ApiOkResponse({ type: TeamEntryResponseDto })
  @ApiBadRequestResponse({ description: VALIDATION_FAILED })
  @ApiForbiddenResponse({ description: READ_FORBIDDEN })
  @ApiNotFoundResponse({
    description: `${TOURNAMENT_NOT_FOUND} TEAM_ENTRY_NOT_FOUND: no entry with this id in this tournament.`,
  })
  async findById(
    @CurrentOrganizationId() organizationId: string,
    @Param('tournamentId', ParseObjectIdPipe) tournamentId: string,
    @Param('id', ParseObjectIdPipe) id: string,
  ): Promise<TeamEntryResponse> {
    return toTeamEntryResponse(await this.entries.findById(organizationId, tournamentId, id));
  }
}
