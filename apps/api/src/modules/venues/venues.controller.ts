import type { VenueResponse } from '@baseball-tournaments/contracts/baseball';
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
import { CreateVenueDto, toCreateVenueInput } from './dto/create-venue.dto';
import { ListVenuesQueryDto } from './dto/list-venues-query.dto';
import { toUpdateVenueInput, UpdateVenueDto } from './dto/update-venue.dto';
import { toVenueResponse, VenueResponseDto } from './dto/venue-response.dto';
import { VenuesService } from './venues.service';

/** Route of the resource, under the global prefix: `/api/organizations/:organizationId/venues`. */
export const VENUES_ROUTE = 'organizations/:organizationId/venues';

const VALIDATION_FAILED = 'VALIDATION_FAILED: invalid body, query, organization id or id (`details.fields`).';
const NOT_FOUND = 'VENUE_NOT_FOUND: no venue with this id in this league.';
const WRITE_NOT_FOUND = `${NOT_FOUND} ORGANIZATION_NOT_FOUND: no organization with this id.`;
const TAKEN = 'VENUE_NAME_TAKEN: another venue of this league has this name (case ignored).';
const UNAUTHENTICATED = 'UNAUTHENTICATED: missing, invalid, expired or revoked access token.';
const READ_FORBIDDEN = 'FORBIDDEN: not a member of this organization. PASSWORD_CHANGE_REQUIRED: change it first.';
const WRITE_FORBIDDEN = 'FORBIDDEN: no admin role in this organization. PASSWORD_CHANGE_REQUIRED: change it first.';

/**
 * The league's venues under `/api/organizations/:organizationId/venues`. HTTP only: it maps each DTO to
 * the service input, passes the caller as the audit actor and maps records to responses. Members read
 * (`@OrganizationMember()`), the board writes (`@OrganizationAdmin()`); a super admin passes both. The
 * service filters every query by the route's organization. There is no DELETE: a venue is deactivated
 * with `PATCH { active: false }`, so a DELETE answers 404 ROUTE_NOT_FOUND like any unknown route.
 */
@ApiTags('venues')
@ApiBearerAuth()
@ApiParam({ name: 'organizationId', description: 'ObjectId of the organization (league).' })
@ApiUnauthorizedResponse({ description: UNAUTHENTICATED })
@Controller(VENUES_ROUTE)
export class VenuesController {
  constructor(private readonly venues: VenuesService) {}

  @Post()
  @OrganizationAdmin()
  @ApiCreatedResponse({ type: VenueResponseDto, description: 'The venue starts active.' })
  @ApiBadRequestResponse({ description: VALIDATION_FAILED })
  @ApiForbiddenResponse({ description: WRITE_FORBIDDEN })
  @ApiNotFoundResponse({ description: 'ORGANIZATION_NOT_FOUND: no organization with this id.' })
  @ApiConflictResponse({ description: TAKEN })
  async create(
    @CurrentOrganizationId() organizationId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateVenueDto,
    @Req() req: AuthRequest,
  ): Promise<VenueResponse> {
    const created = await this.venues.create(organizationId, toCreateVenueInput(dto), auditContextOf(user, req));
    return toVenueResponse(created);
  }

  @Get()
  @OrganizationMember()
  @ApiPaginatedResponse(VenueResponseDto)
  @ApiBadRequestResponse({ description: VALIDATION_FAILED })
  @ApiForbiddenResponse({ description: READ_FORBIDDEN })
  async findPage(
    @CurrentOrganizationId() organizationId: string,
    @Query() query: ListVenuesQueryDto,
  ): Promise<PaginatedResponse<VenueResponse>> {
    const page = await this.venues.findPage(
      organizationId,
      query.active === undefined ? {} : { active: query.active },
      {
        page: query.page,
        limit: query.limit,
      },
    );
    return { ...page, items: page.items.map(toVenueResponse) };
  }

  @Get(':id')
  @OrganizationMember()
  @ApiParam({ name: 'id', description: 'ObjectId of the venue.' })
  @ApiOkResponse({ type: VenueResponseDto })
  @ApiBadRequestResponse({ description: VALIDATION_FAILED })
  @ApiForbiddenResponse({ description: READ_FORBIDDEN })
  @ApiNotFoundResponse({ description: NOT_FOUND })
  async findById(
    @CurrentOrganizationId() organizationId: string,
    @Param('id', ParseObjectIdPipe) id: string,
  ): Promise<VenueResponse> {
    return toVenueResponse(await this.venues.findById(organizationId, id));
  }

  @Patch(':id')
  @OrganizationAdmin()
  @ApiParam({ name: 'id', description: 'ObjectId of the venue.' })
  @ApiOkResponse({ type: VenueResponseDto })
  @ApiBadRequestResponse({ description: `${VALIDATION_FAILED} A body without fields → \`atLeastOneField\`.` })
  @ApiForbiddenResponse({ description: WRITE_FORBIDDEN })
  @ApiNotFoundResponse({ description: WRITE_NOT_FOUND })
  @ApiConflictResponse({ description: TAKEN })
  async update(
    @CurrentOrganizationId() organizationId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseObjectIdPipe) id: string,
    @Body() dto: UpdateVenueDto,
    @Req() req: AuthRequest,
  ): Promise<VenueResponse> {
    const updated = await this.venues.update(organizationId, id, toUpdateVenueInput(dto), auditContextOf(user, req));
    return toVenueResponse(updated);
  }
}
