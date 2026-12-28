import type { TeamManagerCandidateResponse, TeamManagerResponse } from '@baseball-tournaments/contracts/baseball';
import type { PaginatedResponse } from '@baseball-tournaments/contracts/core';
import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Post, Query, Req } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiParam,
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { ApiPaginatedResponse } from '../../common/decorators/api-paginated-response.decorator';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto';
import { ParseObjectIdPipe } from '../../common/pipes/parse-object-id.pipe';
import type { AuthenticatedUser } from '../../core/auth/authenticated-user';
import { OrganizationAdmin } from '../../core/auth/decorators/access-policy.decorators';
import { CurrentOrganizationId, CurrentUser } from '../../core/auth/decorators/current-user.decorator';
import { type AuthRequest, auditContextOf } from '../../core/auth/request-context';
import { AssignTeamManagerDto, toAssignTeamManagerInput } from './dto/assign-team-manager.dto';
import {
  TeamManagerCandidateDto,
  TeamManagerCandidateResponseDto,
  toTeamManagerCandidateResponse,
} from './dto/team-manager-candidate.dto';
import { TeamManagerResponseDto, toTeamManagerResponse } from './dto/team-manager-response.dto';
import { TeamManagersService } from './team-managers.service';

/** Route of the resource, under the global prefix. */
export const TEAM_MANAGERS_ROUTE = 'organizations/:organizationId/teams/:teamId/managers';

/**
 * Limit of the assignment, which looks an account up by email: at most 30 per client in 15 minutes,
 * its own counter (it overrides the `default` throttler on this route only, like the health check).
 * Enough to assign the managers of every team at the start of a season, and it slows down a board
 * member who tries emails to learn which accounts exist.
 */
export const TEAM_MANAGER_ASSIGN_RATE_LIMIT = { limit: 30, ttl: 15 * 60_000 } as const;

const VALIDATION_FAILED = 'VALIDATION_FAILED: invalid body, query, organization id, team id or id (`details.fields`).';
const UNAUTHENTICATED = 'UNAUTHENTICATED: missing, invalid, expired or revoked access token.';
const FORBIDDEN = 'FORBIDDEN: no admin role in this organization. PASSWORD_CHANGE_REQUIRED: change it first.';
const TEAM_NOT_FOUND = 'TEAM_NOT_FOUND: no team with this id in this league.';

/**
 * The managers of a team under `/api/organizations/:organizationId/teams/:teamId/managers`. HTTP only:
 * it maps the DTO, passes the caller as the audit actor and maps records to responses. Board only
 * (`@OrganizationAdmin()`, a super admin passes too) on every route: the list carries emails. The
 * service reads the team filtered by the route's league and fixes the role (`manager`) and scope (the
 * team), so a membership of another role, team or league is never touched through these routes.
 */
@ApiTags('team-managers')
@ApiBearerAuth()
@ApiParam({ name: 'organizationId', description: 'ObjectId of the organization (league).' })
@ApiParam({ name: 'teamId', description: 'ObjectId of the team.' })
@ApiUnauthorizedResponse({ description: UNAUTHENTICATED })
@ApiForbiddenResponse({ description: FORBIDDEN })
@Controller(TEAM_MANAGERS_ROUTE)
export class TeamManagersController {
  constructor(private readonly managers: TeamManagersService) {}

  @Post()
  @OrganizationAdmin()
  @Throttle({ default: TEAM_MANAGER_ASSIGN_RATE_LIMIT })
  @ApiCreatedResponse({ type: TeamManagerResponseDto })
  @ApiBadRequestResponse({ description: VALIDATION_FAILED })
  @ApiNotFoundResponse({
    description: `${TEAM_NOT_FOUND} USER_NOT_FOUND: no active account with this email. ORGANIZATION_NOT_FOUND.`,
  })
  @ApiConflictResponse({
    description: 'TEAM_INACTIVE: the team is deactivated. MEMBERSHIP_EXISTS: the account already manages it.',
  })
  @ApiTooManyRequestsResponse({ description: 'RATE_LIMIT_EXCEEDED: too many assignments from this client.' })
  async assign(
    @CurrentOrganizationId() organizationId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Param('teamId', ParseObjectIdPipe) teamId: string,
    @Body() dto: AssignTeamManagerDto,
    @Req() req: AuthRequest,
  ): Promise<TeamManagerResponse> {
    const created = await this.managers.assign(
      organizationId,
      teamId,
      toAssignTeamManagerInput(dto),
      auditContextOf(user, req),
    );
    return toTeamManagerResponse(created);
  }

  /** Checks an email before assigning it: the active account, or the same 404 as the assignment. */
  @Post('candidate')
  @OrganizationAdmin()
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: TEAM_MANAGER_ASSIGN_RATE_LIMIT })
  @ApiOkResponse({ type: TeamManagerCandidateResponseDto })
  @ApiBadRequestResponse({ description: VALIDATION_FAILED })
  @ApiNotFoundResponse({
    description: `${TEAM_NOT_FOUND} USER_NOT_FOUND: no active account with this email. ORGANIZATION_NOT_FOUND.`,
  })
  @ApiTooManyRequestsResponse({ description: 'RATE_LIMIT_EXCEEDED: too many checks from this client.' })
  async findCandidate(
    @CurrentOrganizationId() organizationId: string,
    @Param('teamId', ParseObjectIdPipe) teamId: string,
    @Body() dto: TeamManagerCandidateDto,
  ): Promise<TeamManagerCandidateResponse> {
    const account = await this.managers.findCandidate(organizationId, teamId, dto.email);
    return toTeamManagerCandidateResponse(account);
  }

  @Get()
  @OrganizationAdmin()
  @ApiPaginatedResponse(TeamManagerResponseDto)
  @ApiBadRequestResponse({ description: VALIDATION_FAILED })
  @ApiNotFoundResponse({ description: TEAM_NOT_FOUND })
  async findPage(
    @CurrentOrganizationId() organizationId: string,
    @Param('teamId', ParseObjectIdPipe) teamId: string,
    @Query() query: PaginationQueryDto,
  ): Promise<PaginatedResponse<TeamManagerResponse>> {
    const page = await this.managers.findPage(organizationId, teamId, { page: query.page, limit: query.limit });
    return { ...page, items: page.items.map(toTeamManagerResponse) };
  }

  @Delete(':membershipId')
  @OrganizationAdmin()
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiParam({ name: 'membershipId', description: 'ObjectId of the manager membership.' })
  @ApiNoContentResponse()
  @ApiBadRequestResponse({ description: VALIDATION_FAILED })
  @ApiNotFoundResponse({
    description: `${TEAM_NOT_FOUND} MEMBERSHIP_NOT_FOUND: no manager membership with this id for this team.`,
  })
  remove(
    @CurrentOrganizationId() organizationId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Param('teamId', ParseObjectIdPipe) teamId: string,
    @Param('membershipId', ParseObjectIdPipe) membershipId: string,
    @Req() req: AuthRequest,
  ): Promise<void> {
    return this.managers.remove(organizationId, teamId, membershipId, auditContextOf(user, req));
  }
}
