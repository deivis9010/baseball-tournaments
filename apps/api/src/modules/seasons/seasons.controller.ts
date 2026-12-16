import type { SeasonResponse } from '@baseball-tournaments/contracts/baseball';
import type { PaginatedResponse } from '@baseball-tournaments/contracts/core';
import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Patch, Post, Query, Req } from '@nestjs/common';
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
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { ApiPaginatedResponse } from '../../common/decorators/api-paginated-response.decorator';
import { ParseObjectIdPipe } from '../../common/pipes/parse-object-id.pipe';
import type { AuthenticatedUser } from '../../core/auth/authenticated-user';
import { OrganizationAdmin, OrganizationMember } from '../../core/auth/decorators/access-policy.decorators';
import { CurrentOrganizationId, CurrentUser } from '../../core/auth/decorators/current-user.decorator';
import { type AuthRequest, auditContextOf } from '../../core/auth/request-context';
import { CreateSeasonDto, toCreateSeasonInput } from './dto/create-season.dto';
import { ListSeasonsQueryDto } from './dto/list-seasons-query.dto';
import { SeasonResponseDto, toSeasonResponse } from './dto/season-response.dto';
import { toUpdateSeasonInput, UpdateSeasonDto } from './dto/update-season.dto';
import { UpdateSeasonStatusDto } from './dto/update-season-status.dto';
import { SeasonsService } from './seasons.service';

/** Route of the resource, under the global prefix: `/api/organizations/:organizationId/seasons`. */
export const SEASONS_ROUTE = 'organizations/:organizationId/seasons';

const VALIDATION_FAILED = 'VALIDATION_FAILED: invalid body, query, organization id or id (`details.fields`).';
const NOT_FOUND = 'SEASON_NOT_FOUND: no season with this id in this league.';
const WRITE_NOT_FOUND = `${NOT_FOUND} ORGANIZATION_NOT_FOUND: no organization with this id.`;
const UNAUTHENTICATED = 'UNAUTHENTICATED: missing, invalid, expired or revoked access token.';
const READ_FORBIDDEN = 'FORBIDDEN: not a member of this organization. PASSWORD_CHANGE_REQUIRED: change it first.';
const WRITE_FORBIDDEN = 'FORBIDDEN: no admin role in this organization. PASSWORD_CHANGE_REQUIRED: change it first.';
const ID_PARAM = { name: 'id', description: 'ObjectId of the season.' } as const;

/**
 * The league's seasons (one per calendar year) under `/api/organizations/:organizationId/seasons`.
 * HTTP only: it maps each DTO to the service input, passes the caller as the audit actor and maps
 * records to responses. Members read (`@OrganizationMember()`), the board writes
 * (`@OrganizationAdmin()`); a super admin passes both. The service filters every query by the route's
 * organization.
 */
@ApiTags('seasons')
@ApiBearerAuth()
@ApiParam({ name: 'organizationId', description: 'ObjectId of the organization (league).' })
@ApiUnauthorizedResponse({ description: UNAUTHENTICATED })
@Controller(SEASONS_ROUTE)
export class SeasonsController {
  constructor(private readonly seasons: SeasonsService) {}

  @Post()
  @OrganizationAdmin()
  @ApiCreatedResponse({ type: SeasonResponseDto, description: 'The season starts planned.' })
  @ApiBadRequestResponse({ description: VALIDATION_FAILED })
  @ApiForbiddenResponse({ description: WRITE_FORBIDDEN })
  @ApiNotFoundResponse({ description: 'ORGANIZATION_NOT_FOUND: no organization with this id.' })
  @ApiConflictResponse({ description: 'SEASON_YEAR_TAKEN: this league already has a season for this year.' })
  async create(
    @CurrentOrganizationId() organizationId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateSeasonDto,
    @Req() req: AuthRequest,
  ): Promise<SeasonResponse> {
    const created = await this.seasons.create(organizationId, toCreateSeasonInput(dto), auditContextOf(user, req));
    return toSeasonResponse(created);
  }

  @Get()
  @OrganizationMember()
  @ApiPaginatedResponse(SeasonResponseDto)
  @ApiBadRequestResponse({ description: VALIDATION_FAILED })
  @ApiForbiddenResponse({ description: READ_FORBIDDEN })
  async findPage(
    @CurrentOrganizationId() organizationId: string,
    @Query() query: ListSeasonsQueryDto,
  ): Promise<PaginatedResponse<SeasonResponse>> {
    const page = await this.seasons.findPage(
      organizationId,
      query.status === undefined ? {} : { status: query.status },
      { page: query.page, limit: query.limit },
    );
    return { ...page, items: page.items.map(toSeasonResponse) };
  }

  @Get(':id')
  @OrganizationMember()
  @ApiParam(ID_PARAM)
  @ApiOkResponse({ type: SeasonResponseDto })
  @ApiBadRequestResponse({ description: VALIDATION_FAILED })
  @ApiForbiddenResponse({ description: READ_FORBIDDEN })
  @ApiNotFoundResponse({ description: NOT_FOUND })
  async findById(
    @CurrentOrganizationId() organizationId: string,
    @Param('id', ParseObjectIdPipe) id: string,
  ): Promise<SeasonResponse> {
    return toSeasonResponse(await this.seasons.findById(organizationId, id));
  }

  @Patch(':id')
  @OrganizationAdmin()
  @ApiParam(ID_PARAM)
  @ApiOkResponse({ type: SeasonResponseDto })
  @ApiBadRequestResponse({
    description: `${VALIDATION_FAILED} A body without \`name\` → \`atLeastOneField\`; \`year\` cannot change.`,
  })
  @ApiForbiddenResponse({ description: WRITE_FORBIDDEN })
  @ApiNotFoundResponse({ description: WRITE_NOT_FOUND })
  async update(
    @CurrentOrganizationId() organizationId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseObjectIdPipe) id: string,
    @Body() dto: UpdateSeasonDto,
    @Req() req: AuthRequest,
  ): Promise<SeasonResponse> {
    const updated = await this.seasons.update(organizationId, id, toUpdateSeasonInput(dto), auditContextOf(user, req));
    return toSeasonResponse(updated);
  }

  @Patch(':id/status')
  @OrganizationAdmin()
  @ApiParam(ID_PARAM)
  @ApiOkResponse({ type: SeasonResponseDto })
  @ApiBadRequestResponse({ description: VALIDATION_FAILED })
  @ApiForbiddenResponse({ description: WRITE_FORBIDDEN })
  @ApiNotFoundResponse({ description: WRITE_NOT_FOUND })
  @ApiConflictResponse({
    description: 'SEASON_STATUS_TRANSITION_INVALID: only planned → active → finished, one step at a time.',
  })
  async changeStatus(
    @CurrentOrganizationId() organizationId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseObjectIdPipe) id: string,
    @Body() dto: UpdateSeasonStatusDto,
    @Req() req: AuthRequest,
  ): Promise<SeasonResponse> {
    const updated = await this.seasons.changeStatus(organizationId, id, dto.status, auditContextOf(user, req));
    return toSeasonResponse(updated);
  }

  @Delete(':id')
  @OrganizationAdmin()
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiParam(ID_PARAM)
  @ApiNoContentResponse()
  @ApiBadRequestResponse({ description: VALIDATION_FAILED })
  @ApiForbiddenResponse({ description: WRITE_FORBIDDEN })
  @ApiNotFoundResponse({ description: WRITE_NOT_FOUND })
  @ApiConflictResponse({ description: 'SEASON_HAS_TOURNAMENTS: the season has tournaments.' })
  delete(
    @CurrentOrganizationId() organizationId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseObjectIdPipe) id: string,
    @Req() req: AuthRequest,
  ): Promise<void> {
    return this.seasons.delete(organizationId, id, auditContextOf(user, req));
  }
}
