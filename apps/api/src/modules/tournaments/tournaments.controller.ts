import type { TournamentResponse } from '@baseball-tournaments/contracts/baseball';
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
import { CreateTournamentDto, toCreateTournamentInput } from './dto/create-tournament.dto';
import { ListTournamentsQueryDto, toTournamentListFilter } from './dto/list-tournaments-query.dto';
import { TournamentResponseDto, toTournamentResponse } from './dto/tournament-response.dto';
import { toUpdateTournamentInput, UpdateTournamentDto } from './dto/update-tournament.dto';
import { toChangeSettingsInput, UpdateTournamentSettingsDto } from './dto/update-tournament-settings.dto';
import { UpdateTournamentStatusDto } from './dto/update-tournament-status.dto';
import { TournamentsService } from './tournaments.service';

/** Route of the resource, under the global prefix: `/api/organizations/:organizationId/tournaments`. */
export const TOURNAMENTS_ROUTE = 'organizations/:organizationId/tournaments';

const VALIDATION_FAILED = 'VALIDATION_FAILED: invalid body, query, organization id or id (`details.fields`).';
const DATES_INVALID =
  'TOURNAMENT_DATES_INVALID: a date that does not exist or endsOn before startsOn. ' +
  'TOURNAMENT_START_OUTSIDE_SEASON_YEAR: startsOn outside the season year. ' +
  'TOURNAMENT_END_TOO_LATE: endsOn after the end of the next year.';
const NOT_FOUND = 'TOURNAMENT_NOT_FOUND: no tournament with this id in this league.';
const WRITE_NOT_FOUND = `${NOT_FOUND} ORGANIZATION_NOT_FOUND: no organization with this id.`;
const REFERENCE_NOT_FOUND = 'SEASON_NOT_FOUND / CATEGORY_NOT_FOUND: no season or category with this id in this league.';
const TAKEN =
  'TOURNAMENT_SLUG_TAKEN: another tournament of this league has this slug. ' +
  'TOURNAMENT_NAME_TAKEN: another tournament of this season has this name (case ignored).';
const UNAUTHENTICATED = 'UNAUTHENTICATED: missing, invalid, expired or revoked access token.';
const READ_FORBIDDEN = 'FORBIDDEN: not a member of this organization. PASSWORD_CHANGE_REQUIRED: change it first.';
const WRITE_FORBIDDEN = 'FORBIDDEN: no admin role in this organization. PASSWORD_CHANGE_REQUIRED: change it first.';
const ID_PARAM = { name: 'id', description: 'ObjectId of the tournament.' } as const;

/**
 * The league's tournaments under `/api/organizations/:organizationId/tournaments`. HTTP only: it maps
 * each DTO to the service input, passes the caller as the audit actor and maps records to responses.
 * Members read (`@OrganizationMember()`), the board writes (`@OrganizationAdmin()`); a super admin
 * passes both. The service filters every query by the route's organization.
 */
@ApiTags('tournaments')
@ApiBearerAuth()
@ApiParam({ name: 'organizationId', description: 'ObjectId of the organization (league).' })
@ApiUnauthorizedResponse({ description: UNAUTHENTICATED })
@Controller(TOURNAMENTS_ROUTE)
export class TournamentsController {
  constructor(private readonly tournaments: TournamentsService) {}

  @Post()
  @OrganizationAdmin()
  @ApiCreatedResponse({ type: TournamentResponseDto, description: 'A draft with the default settings.' })
  @ApiBadRequestResponse({ description: `${VALIDATION_FAILED} ${DATES_INVALID}` })
  @ApiForbiddenResponse({ description: WRITE_FORBIDDEN })
  @ApiNotFoundResponse({ description: `ORGANIZATION_NOT_FOUND: no organization with this id. ${REFERENCE_NOT_FOUND}` })
  @ApiConflictResponse({
    description: `${TAKEN} SEASON_FINISHED: the season is closed. CATEGORY_INACTIVE: the category is deactivated.`,
  })
  async create(
    @CurrentOrganizationId() organizationId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateTournamentDto,
    @Req() req: AuthRequest,
  ): Promise<TournamentResponse> {
    const created = await this.tournaments.create(
      organizationId,
      toCreateTournamentInput(dto),
      auditContextOf(user, req),
    );
    return toTournamentResponse(created);
  }

  @Get()
  @OrganizationMember()
  @ApiPaginatedResponse(TournamentResponseDto)
  @ApiBadRequestResponse({ description: VALIDATION_FAILED })
  @ApiForbiddenResponse({ description: READ_FORBIDDEN })
  async findPage(
    @CurrentOrganizationId() organizationId: string,
    @Query() query: ListTournamentsQueryDto,
  ): Promise<PaginatedResponse<TournamentResponse>> {
    const page = await this.tournaments.findPage(organizationId, toTournamentListFilter(query), {
      page: query.page,
      limit: query.limit,
    });
    return { ...page, items: page.items.map(toTournamentResponse) };
  }

  @Get(':id')
  @OrganizationMember()
  @ApiParam(ID_PARAM)
  @ApiOkResponse({ type: TournamentResponseDto })
  @ApiBadRequestResponse({ description: VALIDATION_FAILED })
  @ApiForbiddenResponse({ description: READ_FORBIDDEN })
  @ApiNotFoundResponse({ description: NOT_FOUND })
  async findById(
    @CurrentOrganizationId() organizationId: string,
    @Param('id', ParseObjectIdPipe) id: string,
  ): Promise<TournamentResponse> {
    return toTournamentResponse(await this.tournaments.findById(organizationId, id));
  }

  @Patch(':id')
  @OrganizationAdmin()
  @ApiParam(ID_PARAM)
  @ApiOkResponse({ type: TournamentResponseDto })
  @ApiBadRequestResponse({
    description: `${VALIDATION_FAILED} A body without fields → \`atLeastOneField\`; \`seasonId\` cannot change. ${DATES_INVALID}`,
  })
  @ApiForbiddenResponse({ description: WRITE_FORBIDDEN })
  @ApiNotFoundResponse({ description: `${WRITE_NOT_FOUND} CATEGORY_NOT_FOUND: no such category in this league.` })
  @ApiConflictResponse({ description: `${TAKEN} CATEGORY_INACTIVE: the new category is deactivated.` })
  async update(
    @CurrentOrganizationId() organizationId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseObjectIdPipe) id: string,
    @Body() dto: UpdateTournamentDto,
    @Req() req: AuthRequest,
  ): Promise<TournamentResponse> {
    const updated = await this.tournaments.update(
      organizationId,
      id,
      toUpdateTournamentInput(dto),
      auditContextOf(user, req),
    );
    return toTournamentResponse(updated);
  }

  @Patch(':id/status')
  @OrganizationAdmin()
  @ApiParam(ID_PARAM)
  @ApiOkResponse({ type: TournamentResponseDto })
  @ApiBadRequestResponse({ description: VALIDATION_FAILED })
  @ApiForbiddenResponse({ description: WRITE_FORBIDDEN })
  @ApiNotFoundResponse({ description: WRITE_NOT_FOUND })
  @ApiConflictResponse({
    description:
      'TOURNAMENT_STATUS_TRANSITION_INVALID: only draft → active → finished, and cancelled from draft or active.',
  })
  async changeStatus(
    @CurrentOrganizationId() organizationId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseObjectIdPipe) id: string,
    @Body() dto: UpdateTournamentStatusDto,
    @Req() req: AuthRequest,
  ): Promise<TournamentResponse> {
    const updated = await this.tournaments.changeStatus(organizationId, id, dto.status, auditContextOf(user, req));
    return toTournamentResponse(updated);
  }

  @Patch(':id/settings')
  @OrganizationAdmin()
  @ApiParam(ID_PARAM)
  @ApiOkResponse({ type: TournamentResponseDto, description: 'With the new settings and the changes appended.' })
  @ApiBadRequestResponse({
    description:
      `${VALIDATION_FAILED} A setting out of its limits, \`null\` for a required setting, an unknown key, ` +
      'a missing or empty reason, or `changes` that change nothing (`atLeastOneField`).',
  })
  @ApiForbiddenResponse({ description: WRITE_FORBIDDEN })
  @ApiNotFoundResponse({ description: WRITE_NOT_FOUND })
  @ApiConflictResponse({ description: 'TOURNAMENT_CLOSED: a finished or cancelled tournament keeps its settings.' })
  async changeSettings(
    @CurrentOrganizationId() organizationId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseObjectIdPipe) id: string,
    @Body() dto: UpdateTournamentSettingsDto,
    @Req() req: AuthRequest,
  ): Promise<TournamentResponse> {
    const updated = await this.tournaments.changeSettings(
      organizationId,
      id,
      toChangeSettingsInput(dto),
      auditContextOf(user, req),
    );
    return toTournamentResponse(updated);
  }

  @Delete(':id')
  @OrganizationAdmin()
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiParam(ID_PARAM)
  @ApiNoContentResponse()
  @ApiBadRequestResponse({ description: VALIDATION_FAILED })
  @ApiForbiddenResponse({ description: WRITE_FORBIDDEN })
  @ApiNotFoundResponse({ description: WRITE_NOT_FOUND })
  @ApiConflictResponse({
    description:
      'TOURNAMENT_NOT_DRAFT: only a draft can be deleted; cancel it instead. ' +
      'TOURNAMENT_HAS_TEAMS: the draft has registered teams; cancel it instead.',
  })
  delete(
    @CurrentOrganizationId() organizationId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseObjectIdPipe) id: string,
    @Req() req: AuthRequest,
  ): Promise<void> {
    return this.tournaments.delete(organizationId, id, auditContextOf(user, req));
  }
}
