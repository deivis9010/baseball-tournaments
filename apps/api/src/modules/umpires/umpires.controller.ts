import type { UmpireResponse } from '@baseball-tournaments/contracts/baseball';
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
import { CreateUmpireDto, toCreateUmpireInput } from './dto/create-umpire.dto';
import { ListUmpiresQueryDto } from './dto/list-umpires-query.dto';
import { toUpdateUmpireInput, UpdateUmpireDto } from './dto/update-umpire.dto';
import { toUmpireResponse, UmpireResponseDto } from './dto/umpire-response.dto';
import { UmpiresService } from './umpires.service';

/** Route of the resource, under the global prefix: `/api/organizations/:organizationId/umpires`. */
export const UMPIRES_ROUTE = 'organizations/:organizationId/umpires';

const VALIDATION_FAILED = 'VALIDATION_FAILED: invalid body, query, organization id or id (`details.fields`).';
const NOT_FOUND = 'UMPIRE_NOT_FOUND: no umpire with this id in this league.';
const WRITE_NOT_FOUND = `${NOT_FOUND} ORGANIZATION_NOT_FOUND: no organization with this id.`;
const TAKEN = 'UMPIRE_NAME_TAKEN: another umpire of this league has this name (case ignored).';
const UNAUTHENTICATED = 'UNAUTHENTICATED: missing, invalid, expired or revoked access token.';
const READ_FORBIDDEN = 'FORBIDDEN: not a member of this organization. PASSWORD_CHANGE_REQUIRED: change it first.';
const WRITE_FORBIDDEN = 'FORBIDDEN: no admin role in this organization. PASSWORD_CHANGE_REQUIRED: change it first.';

/**
 * The league's umpires under `/api/organizations/:organizationId/umpires`. HTTP only: it maps each DTO to
 * the service input, passes the caller as the audit actor and maps records to responses. Members read
 * (`@OrganizationMember()`), the board writes (`@OrganizationAdmin()`); a super admin passes both. The
 * service filters every query by the route's organization. There is no DELETE: an umpire is deactivated
 * with `PATCH { active: false }`, so a DELETE answers 404 ROUTE_NOT_FOUND like any unknown route.
 */
@ApiTags('umpires')
@ApiBearerAuth()
@ApiParam({ name: 'organizationId', description: 'ObjectId of the organization (league).' })
@ApiUnauthorizedResponse({ description: UNAUTHENTICATED })
@Controller(UMPIRES_ROUTE)
export class UmpiresController {
  constructor(private readonly umpires: UmpiresService) {}

  @Post()
  @OrganizationAdmin()
  @ApiCreatedResponse({ type: UmpireResponseDto, description: 'The umpire starts active.' })
  @ApiBadRequestResponse({ description: VALIDATION_FAILED })
  @ApiForbiddenResponse({ description: WRITE_FORBIDDEN })
  @ApiNotFoundResponse({ description: 'ORGANIZATION_NOT_FOUND: no organization with this id.' })
  @ApiConflictResponse({ description: TAKEN })
  async create(
    @CurrentOrganizationId() organizationId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateUmpireDto,
    @Req() req: AuthRequest,
  ): Promise<UmpireResponse> {
    const created = await this.umpires.create(organizationId, toCreateUmpireInput(dto), auditContextOf(user, req));
    return toUmpireResponse(created);
  }

  @Get()
  @OrganizationMember()
  @ApiPaginatedResponse(UmpireResponseDto)
  @ApiBadRequestResponse({ description: VALIDATION_FAILED })
  @ApiForbiddenResponse({ description: READ_FORBIDDEN })
  async findPage(
    @CurrentOrganizationId() organizationId: string,
    @Query() query: ListUmpiresQueryDto,
  ): Promise<PaginatedResponse<UmpireResponse>> {
    const page = await this.umpires.findPage(
      organizationId,
      query.active === undefined ? {} : { active: query.active },
      {
        page: query.page,
        limit: query.limit,
      },
    );
    return { ...page, items: page.items.map(toUmpireResponse) };
  }

  @Get(':id')
  @OrganizationMember()
  @ApiParam({ name: 'id', description: 'ObjectId of the umpire.' })
  @ApiOkResponse({ type: UmpireResponseDto })
  @ApiBadRequestResponse({ description: VALIDATION_FAILED })
  @ApiForbiddenResponse({ description: READ_FORBIDDEN })
  @ApiNotFoundResponse({ description: NOT_FOUND })
  async findById(
    @CurrentOrganizationId() organizationId: string,
    @Param('id', ParseObjectIdPipe) id: string,
  ): Promise<UmpireResponse> {
    return toUmpireResponse(await this.umpires.findById(organizationId, id));
  }

  @Patch(':id')
  @OrganizationAdmin()
  @ApiParam({ name: 'id', description: 'ObjectId of the umpire.' })
  @ApiOkResponse({ type: UmpireResponseDto })
  @ApiBadRequestResponse({ description: `${VALIDATION_FAILED} A body without fields → \`atLeastOneField\`.` })
  @ApiForbiddenResponse({ description: WRITE_FORBIDDEN })
  @ApiNotFoundResponse({ description: WRITE_NOT_FOUND })
  @ApiConflictResponse({ description: TAKEN })
  async update(
    @CurrentOrganizationId() organizationId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseObjectIdPipe) id: string,
    @Body() dto: UpdateUmpireDto,
    @Req() req: AuthRequest,
  ): Promise<UmpireResponse> {
    const updated = await this.umpires.update(organizationId, id, toUpdateUmpireInput(dto), auditContextOf(user, req));
    return toUmpireResponse(updated);
  }
}
