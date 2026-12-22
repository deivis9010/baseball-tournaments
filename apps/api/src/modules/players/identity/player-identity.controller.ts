import type { PlayerIdentityResponse } from '@baseball-tournaments/contracts/baseball';
import { Body, Controller, Get, Header, Param, Put, Req } from '@nestjs/common';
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
import { ParseObjectIdPipe } from '../../../common/pipes/parse-object-id.pipe';
import type { AuthenticatedUser } from '../../../core/auth/authenticated-user';
import { OrganizationAdmin } from '../../../core/auth/decorators/access-policy.decorators';
import { CurrentOrganizationId, CurrentUser } from '../../../core/auth/decorators/current-user.decorator';
import { type AuthRequest, auditContextOf } from '../../../core/auth/request-context';
import { PlayerIdentityResponseDto, toPlayerIdentityResponse } from './dto/player-identity-response.dto';
import { SetPlayerIdentityDto, toSetIdentityInput } from './dto/set-player-identity.dto';
import { PlayerIdentityService } from './player-identity.service';

/** Route of the resource, under the global prefix. */
export const PLAYER_IDENTITY_ROUTE = 'organizations/:organizationId/players/:id/identity';

/**
 * The CURP of a player, for the board only (`@OrganizationAdmin()`; a super admin passes too). Both routes
 * answer the masked CURP and `Cache-Control: no-store`. HTTP only: the rules live in the service.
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
  async set(
    @CurrentOrganizationId() organizationId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseObjectIdPipe) id: string,
    @Body() dto: SetPlayerIdentityDto,
    @Req() req: AuthRequest,
  ): Promise<PlayerIdentityResponse> {
    const saved = await this.identities.set(organizationId, id, toSetIdentityInput(dto), auditContextOf(user, req));
    return toPlayerIdentityResponse(saved);
  }
}
