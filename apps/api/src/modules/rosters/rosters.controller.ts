import {
  LEAGUE_ROLES,
  type ProposedRosterEntryResponse,
  type RosterEntryResponse,
} from '@baseball-tournaments/contracts/baseball';
import type { PaginatedResponse } from '@baseball-tournaments/contracts/core';
import { Body, Controller, Get, Header, Param, Patch, Post, Query, Req } from '@nestjs/common';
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
import { Throttle } from '@nestjs/throttler';
import { ApiPaginatedResponse } from '../../common/decorators/api-paginated-response.decorator';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto';
import { ParseObjectIdPipe } from '../../common/pipes/parse-object-id.pipe';
import type { AuthenticatedUser } from '../../core/auth/authenticated-user';
import { OrganizationRoles } from '../../core/auth/decorators/access-policy.decorators';
import { CurrentOrganizationId, CurrentUser } from '../../core/auth/decorators/current-user.decorator';
import { type AuthRequest, auditContextOf } from '../../core/auth/request-context';
import { ChangeRosterEntryStatusDto, toChangeRosterEntryStatusInput } from './dto/change-roster-entry-status.dto';
import { ProposeRosterEntryDto, toProposeRosterEntryInput } from './dto/propose-roster-entry.dto';
import {
  ProposedRosterEntryResponseDto,
  RosterEntryResponseDto,
  toProposedRosterEntryResponse,
  toRosterEntryResponse,
} from './dto/roster-entry-response.dto';
import { RostersService } from './rosters.service';

/** Route of the resource, under the global prefix. */
export const ROSTER_ENTRIES_ROUTE =
  'organizations/:organizationId/tournaments/:tournamentId/team-entries/:teamEntryId/roster-entries';

/**
 * Limit of the proposals: at most 120 per client in 15 minutes, its own counter (it overrides the
 * `default` throttler on this route only, like the manager assignment). Enough for a board that captures
 * whole rosters (about 20 players per team) or several managers behind one field Wi-Fi or carrier NAT,
 * and it slows down anyone who tries CURPs or player ids; each refused probe is also audited.
 */
export const ROSTER_PROPOSE_RATE_LIMIT = { limit: 120, ttl: 15 * 60_000 } as const;

const VALIDATION_FAILED =
  'VALIDATION_FAILED: invalid body, query, organization, tournament or team entry id (`details.fields`).';
const NOT_FOUND =
  'TOURNAMENT_NOT_FOUND: no tournament with this id in this league. TEAM_ENTRY_NOT_FOUND: no entry with this id in this tournament.';
const UNAUTHENTICATED = 'UNAUTHENTICATED: missing, invalid, expired or revoked access token.';

/**
 * The roster of a team entry under
 * `/api/organizations/:organizationId/tournaments/:tournamentId/team-entries/:teamEntryId/roster-entries`.
 * HTTP only: it maps the DTO to the service input, passes the caller (for the team scope) and the audit
 * context, and maps views to responses. The board and managers propose, and board, scorers and managers
 * read, and the board and managers change the status (`@OrganizationRoles`; a scorer never does). The
 * service keeps the decisions (approve, reject) to the board and narrows a manager to releasing its own
 * teams' entries (403 otherwise). Answers
 * `Cache-Control: no-store`: an answer may hold the names of players not approved yet.
 */
@ApiTags('rosters')
@ApiBearerAuth()
@ApiParam({ name: 'organizationId', description: 'ObjectId of the organization (league).' })
@ApiParam({ name: 'tournamentId', description: 'ObjectId of the tournament.' })
@ApiParam({ name: 'teamEntryId', description: 'ObjectId of the team entry.' })
@ApiUnauthorizedResponse({ description: UNAUTHENTICATED })
@Controller(ROSTER_ENTRIES_ROUTE)
export class RostersController {
  constructor(private readonly rosters: RostersService) {}

  @Post()
  @OrganizationRoles(LEAGUE_ROLES.BOARD, LEAGUE_ROLES.MANAGER)
  @Throttle({ default: ROSTER_PROPOSE_RATE_LIMIT })
  @Header('Cache-Control', 'no-store')
  @ApiCreatedResponse({ type: ProposedRosterEntryResponseDto, description: 'The entry starts `proposed`.' })
  @ApiBadRequestResponse({
    description:
      `${VALIDATION_FAILED} Both or neither of \`playerId\` and \`newPlayer\` → \`exactlyOneOf\`. ` +
      'ROSTER_NUMBER_INVALID: not a whole number 0–99. PLAYER_CURP_INVALID, PLAYER_CURP_MINOR, PLAYER_NOTICE_NOT_ACCEPTED.',
  })
  @ApiForbiddenResponse({
    description: 'FORBIDDEN: neither board nor manager, or a manager of another team. PASSWORD_CHANGE_REQUIRED.',
  })
  @ApiNotFoundResponse({ description: `${NOT_FOUND} PLAYER_NOT_FOUND. ORGANIZATION_NOT_FOUND.` })
  @ApiConflictResponse({
    description:
      'TOURNAMENT_CLOSED, ROSTER_PLAYER_ALREADY_REGISTERED (`details.teamEntryId` for the board ' +
      'only), ROSTER_TRANSFER_LIMIT_REACHED, ROSTER_ONE_CATEGORY_PER_SEASON, ROSTER_NUMBER_TAKEN.',
  })
  async propose(
    @CurrentOrganizationId() organizationId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Param('tournamentId', ParseObjectIdPipe) tournamentId: string,
    @Param('teamEntryId', ParseObjectIdPipe) teamEntryId: string,
    @Body() dto: ProposeRosterEntryDto,
    @Req() req: AuthRequest,
  ): Promise<ProposedRosterEntryResponse> {
    const created = await this.rosters.propose(
      organizationId,
      tournamentId,
      teamEntryId,
      toProposeRosterEntryInput(dto),
      user,
      auditContextOf(user, req),
    );
    return toProposedRosterEntryResponse(created);
  }

  @Get()
  @OrganizationRoles(LEAGUE_ROLES.BOARD, LEAGUE_ROLES.SCORER, LEAGUE_ROLES.MANAGER)
  @Header('Cache-Control', 'no-store')
  @ApiPaginatedResponse(RosterEntryResponseDto)
  @ApiBadRequestResponse({ description: VALIDATION_FAILED })
  @ApiForbiddenResponse({
    description: 'FORBIDDEN: no board, scorer or manager role, or a manager of another team. PASSWORD_CHANGE_REQUIRED.',
  })
  @ApiNotFoundResponse({ description: NOT_FOUND })
  async findPage(
    @CurrentOrganizationId() organizationId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Param('tournamentId', ParseObjectIdPipe) tournamentId: string,
    @Param('teamEntryId', ParseObjectIdPipe) teamEntryId: string,
    @Query() query: PaginationQueryDto,
  ): Promise<PaginatedResponse<RosterEntryResponse>> {
    const page = await this.rosters.findPage(organizationId, tournamentId, teamEntryId, user, {
      page: query.page,
      limit: query.limit,
    });
    return { ...page, items: page.items.map(toRosterEntryResponse) };
  }

  @Patch(':id/status')
  @OrganizationRoles(LEAGUE_ROLES.BOARD, LEAGUE_ROLES.MANAGER)
  @Header('Cache-Control', 'no-store')
  @ApiParam({ name: 'id', description: 'ObjectId of the roster entry.' })
  @ApiOkResponse({ type: RosterEntryResponseDto, description: 'The entry `approved`, `rejected` or `released`.' })
  @ApiBadRequestResponse({
    description:
      `${VALIDATION_FAILED} A rejection without \`reason\` → \`requiredToReject\`, a release without one → ` +
      '`requiredToRelease`; `reason` on an approval or `curpExceptionReason` on a rejection or release → `notForDecision`.',
  })
  @ApiForbiddenResponse({
    description:
      'FORBIDDEN: neither board nor manager; a manager approving or rejecting; a manager of another team. ' +
      'PASSWORD_CHANGE_REQUIRED.',
  })
  @ApiNotFoundResponse({
    description: `${NOT_FOUND} ROSTER_ENTRY_NOT_FOUND: no entry with this id in this team entry. ORGANIZATION_NOT_FOUND.`,
  })
  @ApiConflictResponse({
    description:
      'ROSTER_ENTRY_REVISION_CONFLICT, ROSTER_STATUS_TRANSITION_INVALID (a decision of an entry not `proposed`, ' +
      'a release of one not `approved`), TOURNAMENT_CLOSED, ' +
      'ROSTER_CURP_REQUIRED, ROSTER_NUMBER_TAKEN, ROSTER_TRANSFER_LIMIT_REACHED, ROSTER_ONE_CATEGORY_PER_SEASON, ' +
      'ROSTER_PLAYER_ALREADY_REGISTERED.',
  })
  async changeStatus(
    @CurrentOrganizationId() organizationId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Param('tournamentId', ParseObjectIdPipe) tournamentId: string,
    @Param('teamEntryId', ParseObjectIdPipe) teamEntryId: string,
    @Param('id', ParseObjectIdPipe) id: string,
    @Body() dto: ChangeRosterEntryStatusDto,
    @Req() req: AuthRequest,
  ): Promise<RosterEntryResponse> {
    const changed = await this.rosters.changeStatus(
      organizationId,
      tournamentId,
      teamEntryId,
      id,
      toChangeRosterEntryStatusInput(dto),
      user,
      auditContextOf(user, req),
    );
    return toRosterEntryResponse(changed);
  }
}
