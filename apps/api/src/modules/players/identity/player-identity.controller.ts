import type { PlayerIdentityResponse, RevealPlayerIdentityResponse } from '@baseball-tournaments/contracts/baseball';
import { Body, Controller, Get, Header, HttpCode, HttpStatus, Param, Post, Put, Req } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiConflictResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiParam,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { ParseObjectIdPipe } from '../../../common/pipes/parse-object-id.pipe';
import type { AuthenticatedUser } from '../../../core/auth/authenticated-user';
import { LEAGUE_ROLES } from '@baseball-tournaments/contracts/baseball';
import { OrganizationAdmin, OrganizationRoles } from '../../../core/auth/decorators/access-policy.decorators';
import { CurrentOrganizationId, CurrentUser } from '../../../core/auth/decorators/current-user.decorator';
import { type AuthRequest, auditContextOf } from '../../../core/auth/request-context';
import { PlayerIdentityResponseDto, toPlayerIdentityResponse } from './dto/player-identity-response.dto';
import { RevealPlayerIdentityResponseDto } from './dto/reveal-player-identity-response.dto';
import { SetPlayerIdentityDto, toSetIdentityInput } from './dto/set-player-identity.dto';
import { PlayerIdentityService } from './player-identity.service';

/** Route of the resource, under the global prefix. */
export const PLAYER_IDENTITY_ROUTE = 'organizations/:organizationId/players/:id/identity';

/**
 * Limit of saving a CURP: at most 30 per client in 15 minutes, its own counter (it overrides the
 * `default` throttler on this route only). `409 PLAYER_CURP_TAKEN` tells whether a CURP is registered,
 * so this slows down anyone who tries CURPs; a manager's rejected attempts are also audited.
 */
export const PLAYER_IDENTITY_SET_RATE_LIMIT = { limit: 30, ttl: 15 * 60_000 } as const;

/**
 * The CURP of a player, for the board (`@OrganizationAdmin()`; a super admin passes too). `PUT` also takes
 * a manager (`@OrganizationRoles(board, manager)`), whom the service lets save only the first CURP of a
 * player on one of its teams' rosters. `GET` and `PUT` answer the masked CURP; `POST .../reveal` answers the full one and is audited (a `POST`, because
 * it writes an audit entry and must never be cached or prefetched). Every route answers
 * `Cache-Control: no-store`. HTTP only: the rules live in the service.
 */
@ApiTags('players')
@ApiBearerAuth()
@ApiParam({ name: 'organizationId', description: 'ObjectId of the organization (league).' })
@ApiParam({ name: 'id', description: 'ObjectId of the player.' })
@ApiUnauthorizedResponse({ description: 'UNAUTHENTICATED: missing, invalid, expired or revoked access token.' })
@ApiForbiddenResponse({
  description: 'FORBIDDEN: no admin role in this organization. PASSWORD_CHANGE_REQUIRED: change it first.',
})
@OrganizationAdmin()
@Controller(PLAYER_IDENTITY_ROUTE)
export class PlayerIdentityController {
  constructor(private readonly identities: PlayerIdentityService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  @ApiOkResponse({ type: PlayerIdentityResponseDto })
  @ApiBadRequestResponse({ description: 'VALIDATION_FAILED: invalid organization id or id (`details.fields`).' })
  @ApiNotFoundResponse({ description: 'PLAYER_NOT_FOUND: no player with this id in this league.' })
  async find(
    @CurrentOrganizationId() organizationId: string,
    @Param('id', ParseObjectIdPipe) id: string,
  ): Promise<PlayerIdentityResponse> {
    return toPlayerIdentityResponse(await this.identities.find(organizationId, id));
  }

  @Put()
  @OrganizationRoles(LEAGUE_ROLES.BOARD, LEAGUE_ROLES.MANAGER)
  @Throttle({ default: PLAYER_IDENTITY_SET_RATE_LIMIT })
  @Header('Cache-Control', 'no-store')
  @ApiOkResponse({ type: PlayerIdentityResponseDto })
  @ApiBadRequestResponse({
    description:
      'VALIDATION_FAILED: invalid body, organization id or id (`details.fields`). PLAYER_CURP_INVALID: not a CURP. ' +
      'PLAYER_CURP_MINOR: under 18 today. PLAYER_NOTICE_NOT_ACCEPTED: not accepted, or not the current version.',
  })
  @ApiNotFoundResponse({
    description: 'PLAYER_NOT_FOUND: no player with this id in this league. ORGANIZATION_NOT_FOUND.',
  })
  @ApiConflictResponse({
    description:
      'PLAYER_CURP_TAKEN: another player of the league has it. ' +
      'PLAYER_CURP_ALREADY_SET: the player has a CURP and `replace` is not `true`.',
  })
  @ApiForbiddenResponse({
    description:
      'FORBIDDEN: neither board nor manager; or a manager whose teams do not have the player on an active ' +
      'roster entry, or who sends `replace`. PASSWORD_CHANGE_REQUIRED: change it first.',
  })
  async set(
    @CurrentOrganizationId() organizationId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseObjectIdPipe) id: string,
    @Body() dto: SetPlayerIdentityDto,
    @Req() req: AuthRequest,
  ): Promise<PlayerIdentityResponse> {
    const saved = await this.identities.set(
      organizationId,
      id,
      toSetIdentityInput(dto),
      auditContextOf(user, req),
      user,
    );
    return toPlayerIdentityResponse(saved);
  }

  @Post('reveal')
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'no-store')
  @ApiOkResponse({ type: RevealPlayerIdentityResponseDto })
  @ApiBadRequestResponse({ description: 'VALIDATION_FAILED: invalid organization id or id (`details.fields`).' })
  @ApiNotFoundResponse({
    description:
      'PLAYER_NOT_FOUND: no player with this id in this league. PLAYER_CURP_NOT_SET: the player has no CURP.',
  })
  async reveal(
    @CurrentOrganizationId() organizationId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseObjectIdPipe) id: string,
    @Req() req: AuthRequest,
  ): Promise<RevealPlayerIdentityResponse> {
    return { curp: await this.identities.reveal(organizationId, id, auditContextOf(user, req)) };
  }
}
