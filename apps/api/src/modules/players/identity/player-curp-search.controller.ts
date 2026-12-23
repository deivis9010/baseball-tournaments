import type { PlayerResponse } from '@baseball-tournaments/contracts/baseball';
import { Body, Controller, Header, HttpCode, HttpStatus, Post, Req } from '@nestjs/common';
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
import type { AuthenticatedUser } from '../../../core/auth/authenticated-user';
import { OrganizationAdmin } from '../../../core/auth/decorators/access-policy.decorators';
import { CurrentOrganizationId, CurrentUser } from '../../../core/auth/decorators/current-user.decorator';
import { type AuthRequest, auditContextOf } from '../../../core/auth/request-context';
import { PlayerResponseDto, toPlayerResponse } from '../dto/player-response.dto';
import { SearchPlayerByCurpDto } from './dto/search-player-by-curp.dto';
import { PlayerIdentityService } from './player-identity.service';

/**
 * Route of the search, under the global prefix. A literal segment after `players`: no `POST players/:id`
 * exists, and the module registers this controller before `PlayersController`, so a future one could not
 * capture it either.
 */
export const PLAYER_CURP_SEARCH_ROUTE = 'organizations/:organizationId/players/search-by-curp';

/**
 * Finds the league's player with a CURP, for the board only (`@OrganizationAdmin()`; a super admin passes
 * too). A `POST` with the CURP in the body, so it never goes in a URL, a log line or the browser history.
 * Answers `Cache-Control: no-store`. HTTP only: the rules and the audit entry live in the service.
 */
@ApiTags('players')
@ApiBearerAuth()
@ApiParam({ name: 'organizationId', description: 'ObjectId of the organization (league).' })
@ApiUnauthorizedResponse({ description: 'UNAUTHENTICATED: missing, invalid, expired or revoked access token.' })
@ApiForbiddenResponse({
  description: 'FORBIDDEN: no admin role in this organization. PASSWORD_CHANGE_REQUIRED: change it first.',
})
@OrganizationAdmin()
@Controller(PLAYER_CURP_SEARCH_ROUTE)
export class PlayerCurpSearchController {
  constructor(private readonly identities: PlayerIdentityService) {}

  @Post()
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'no-store')
  @ApiOkResponse({ type: PlayerResponseDto, description: 'The player with that CURP in this league.' })
  @ApiBadRequestResponse({
    description:
      'VALIDATION_FAILED: invalid body or organization id (`details.fields`). PLAYER_CURP_INVALID: not a CURP.',
  })
  @ApiNotFoundResponse({
    description: 'PLAYER_NOT_FOUND: no player of this league has that CURP. ORGANIZATION_NOT_FOUND.',
  })
  async search(
    @CurrentOrganizationId() organizationId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: SearchPlayerByCurpDto,
    @Req() req: AuthRequest,
  ): Promise<PlayerResponse> {
    const found = await this.identities.findPlayerByCurp(organizationId, dto.curp, auditContextOf(user, req));
    return toPlayerResponse(found);
  }
}
