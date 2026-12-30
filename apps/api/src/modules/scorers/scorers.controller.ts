import type { ScorerResponse } from '@baseball-tournaments/contracts/baseball';
import { Controller, Get, Header } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiParam,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { OrganizationAdmin } from '../../core/auth/decorators/access-policy.decorators';
import { CurrentOrganizationId } from '../../core/auth/decorators/current-user.decorator';
import { ScorerDto } from '../games/dto/game-response.dto';
import { toScorerResponse } from './dto/scorer-response.dto';
import { ScorersService } from './scorers.service';

/** Route of the resource, under the global prefix: the league's scorers, next to its umpires and venues. */
export const SCORERS_ROUTE = 'organizations/:organizationId/scorers';

/**
 * The scorers of a league under `/api/organizations/:organizationId/scorers`, read only. Board only
 * (`@OrganizationAdmin()`, a super admin passes too): the list carries emails, the same exposure the
 * board has for its team managers. `Cache-Control: no-store`, so no shared cache keeps the emails.
 * Unpaged: a league has a handful of scorers (the core reads at most `ROLE_MEMBERS_LIMIT`).
 */
@ApiTags('scorers')
@ApiBearerAuth()
@ApiParam({ name: 'organizationId', description: 'ObjectId of the organization (league).' })
@ApiUnauthorizedResponse({ description: 'UNAUTHENTICATED: missing, invalid, expired or revoked access token.' })
@ApiForbiddenResponse({
  description: 'FORBIDDEN: no admin role in this organization. PASSWORD_CHANGE_REQUIRED: change it first.',
})
@Controller(SCORERS_ROUTE)
export class ScorersController {
  constructor(private readonly scorers: ScorersService) {}

  @Get()
  @OrganizationAdmin()
  @Header('Cache-Control', 'no-store')
  @ApiOkResponse({
    type: [ScorerDto],
    description: 'The active accounts with a scorer membership of the league, by display name, then email.',
  })
  @ApiNotFoundResponse({ description: 'ORGANIZATION_NOT_FOUND.' })
  async list(@CurrentOrganizationId() organizationId: string): Promise<ScorerResponse[]> {
    return (await this.scorers.list(organizationId)).map(toScorerResponse);
  }
}
