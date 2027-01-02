import type { GameParticipantsResponse } from '@baseball-tournaments/contracts/baseball';
import { Controller, Get, Header, Param } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiParam,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { ParseObjectIdPipe } from '../../common/pipes/parse-object-id.pipe';
import type { AuthenticatedUser } from '../../core/auth/authenticated-user';
import { OrganizationMember } from '../../core/auth/decorators/access-policy.decorators';
import { CurrentOrganizationId, CurrentUser } from '../../core/auth/decorators/current-user.decorator';
import { isOrganizationAdmin } from '../../core/organizations/organization-access';
import { OrganizationRoles as OrganizationRoleRegistry } from '../../core/organizations/organization-roles';
import { TeamAccessService } from '../league/team-access.service';
import { GameParticipantsResponseDto, toGameParticipantsResponse } from './dto/game-report-response.dto';
import { GameReportsService } from './game-reports.service';

/** Route of the resource, under the global prefix. */
export const GAME_PARTICIPANTS_ROUTE =
  'organizations/:organizationId/tournaments/:tournamentId/games/:gameId/participants';

/**
 * Who played a published game, under
 * `/api/organizations/:organizationId/tournaments/:tournamentId/games/:gameId/participants`. HTTP only: it
 * tells the service whether the caller is the board (`@OrganizationAdmin()`'s test), reads every team (the
 * board, a super admin or a scorer of the league) or manages some teams of the league, and the service
 * narrows `@OrganizationMember()` to those. The answer is personal (`Cache-Control: no-store`).
 */
@ApiTags('game-reports')
@ApiBearerAuth()
@ApiParam({ name: 'organizationId', description: 'ObjectId of the organization (league).' })
@ApiParam({ name: 'tournamentId', description: 'ObjectId of the tournament.' })
@ApiParam({ name: 'gameId', description: 'ObjectId of the game.' })
@ApiUnauthorizedResponse({ description: 'UNAUTHENTICATED: missing, invalid, expired or revoked access token.' })
@Controller(GAME_PARTICIPANTS_ROUTE)
export class GameParticipantsController {
  constructor(
    private readonly reports: GameReportsService,
    private readonly teamAccess: TeamAccessService,
    private readonly roles: OrganizationRoleRegistry,
  ) {}

  @Get()
  @OrganizationMember()
  @Header('Cache-Control', 'no-store')
  @ApiOkResponse({
    type: GameParticipantsResponseDto,
    description: 'The participants of the approved version of a published game, by side.',
  })
  @ApiBadRequestResponse({
    description: 'VALIDATION_FAILED: invalid organization id, tournament id or game id (`details.fields`).',
  })
  @ApiForbiddenResponse({
    description:
      'FORBIDDEN: not a member of this organization, or neither the board, a scorer of the league nor a ' +
      'manager of one of the two teams. PASSWORD_CHANGE_REQUIRED: change it first.',
  })
  @ApiNotFoundResponse({
    description:
      'TOURNAMENT_NOT_FOUND, GAME_NOT_FOUND: no such tournament or game in this league. GAME_REPORT_NOT_FOUND: ' +
      'the game is not published.',
  })
  async findParticipants(
    @CurrentOrganizationId() organizationId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Param('tournamentId', ParseObjectIdPipe) tournamentId: string,
    @Param('gameId', ParseObjectIdPipe) gameId: string,
  ): Promise<GameParticipantsResponse> {
    const view = await this.reports.findParticipants(organizationId, tournamentId, gameId, {
      isBoard: isOrganizationAdmin(user, organizationId, this.roles),
      readsEveryTeam: this.teamAccess.canReadEveryTeam(user, organizationId),
      managedTeamIds: this.teamAccess.managedTeamIds(user, organizationId),
    });
    return toGameParticipantsResponse(view);
  }
}
