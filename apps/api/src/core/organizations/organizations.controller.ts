import {
  type MembershipResponse,
  type MembershipWithAccountResponse,
  type OrganizationResponse,
  type PaginatedResponse,
  PLATFORM_ROLES,
} from '@baseball-tournaments/contracts/core';
import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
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
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto';
import { ParseObjectIdPipe } from '../../common/pipes/parse-object-id.pipe';
import type { AuthenticatedUser } from '../auth/authenticated-user';
import { OrganizationAdmin, PlatformRoles } from '../auth/decorators/access-policy.decorators';
import { CurrentOrganizationId, CurrentUser } from '../auth/decorators/current-user.decorator';
import { type AuthRequest, auditContextOf } from '../auth/request-context';
import { CreateMembershipDto, toCreateMembershipInput } from './dto/create-membership.dto';
import { CreateOrganizationDto, toCreateOrganizationInput } from './dto/create-organization.dto';
import { UpdateOrganizationDto, toUpdateOrganizationInput } from './dto/update-organization.dto';
import {
  MembershipResponseDto,
  MembershipWithAccountResponseDto,
  OrganizationResponseDto,
  toMembershipResponse,
  toMembershipWithAccountResponse,
  toOrganizationResponse,
} from './dto/organization-response.dto';
import { OrganizationsService } from './organizations.service';

const UNAUTHENTICATED = 'UNAUTHENTICATED: missing, invalid, expired or revoked access token.';
const NOT_SUPER_ADMIN = 'FORBIDDEN: not a super admin. PASSWORD_CHANGE_REQUIRED: change it first.';
const NOT_ADMIN = 'FORBIDDEN: no admin role in this organization. PASSWORD_CHANGE_REQUIRED: change it first.';
const VALIDATION_FAILED = 'VALIDATION_FAILED: invalid body, query or id (`details.fields`).';
const ROLE_REJECTED = `${VALIDATION_FAILED} A role the app did not register → \`isOrganizationRole\` on \`role\`.`;
const ORGANIZATION_NOT_FOUND = 'ORGANIZATION_NOT_FOUND: no organization with this id.';
const SLUG_TAKEN = 'ORGANIZATION_SLUG_TAKEN: another organization has this slug.';

/**
 * Organizations and memberships under `/api/organizations`. HTTP only: the controller maps the DTOs
 * and passes the caller as the audit actor; the service decides.
 *
 * Access (deny by default, one policy per route):
 * - creating, listing and updating (rename, slug) organizations, and adding or removing memberships:
 *   super admin only (`@PlatformRoles`), never the board of the organization. Granting roles is platform
 *   administration in H6.
 * - listing the memberships of an organization (`GET …/memberships`, ids only): its admins
 *   (`@OrganizationAdmin`, a super admin passes too); the only member endpoint for organization admins in H6.
 * - listing the members of an organization with their accounts (`GET …/members`: email, display name,
 *   active): super admin only (`@PlatformRoles`), never the board of the organization. It carries emails,
 *   so it is sent with `Cache-Control: no-store`.
 *
 * The membership routes address one organization: a membership of another one answers the same 404
 * MEMBERSHIP_NOT_FOUND as a missing one, because the delete filters by the route's organization.
 */
@ApiTags('organizations')
@ApiBearerAuth()
@ApiUnauthorizedResponse({ description: UNAUTHENTICATED })
@Controller('organizations')
export class OrganizationsController {
  constructor(private readonly organizations: OrganizationsService) {}

  @Post()
  @PlatformRoles(PLATFORM_ROLES.SUPER_ADMIN)
  @ApiCreatedResponse({ type: OrganizationResponseDto, description: 'The organization starts active.' })
  @ApiBadRequestResponse({ description: VALIDATION_FAILED })
  @ApiForbiddenResponse({ description: NOT_SUPER_ADMIN })
  @ApiConflictResponse({ description: SLUG_TAKEN })
  async create(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateOrganizationDto,
    @Req() req: AuthRequest,
  ): Promise<OrganizationResponse> {
    const created = await this.organizations.createOrganization(
      toCreateOrganizationInput(dto),
      auditContextOf(user, req),
    );
    return toOrganizationResponse(created);
  }

  @Get()
  @PlatformRoles(PLATFORM_ROLES.SUPER_ADMIN)
  @ApiPaginatedResponse(OrganizationResponseDto)
  @ApiBadRequestResponse({ description: VALIDATION_FAILED })
  @ApiForbiddenResponse({ description: NOT_SUPER_ADMIN })
  async findPage(@Query() query: PaginationQueryDto): Promise<PaginatedResponse<OrganizationResponse>> {
    const page = await this.organizations.listOrganizations({ page: query.page, limit: query.limit });
    return { ...page, items: page.items.map(toOrganizationResponse) };
  }

  @Patch(':organizationId')
  @PlatformRoles(PLATFORM_ROLES.SUPER_ADMIN)
  @ApiParam({ name: 'organizationId', description: 'ObjectId of the organization.' })
  @ApiOkResponse({
    type: OrganizationResponseDto,
    description: 'The organization after the change; unchanged (and not audited) when nothing changes.',
  })
  @ApiBadRequestResponse({
    description: `${VALIDATION_FAILED} An empty body → \`atLeastOneField\` on \`name\` and \`slug\`.`,
  })
  @ApiForbiddenResponse({ description: NOT_SUPER_ADMIN })
  @ApiNotFoundResponse({ description: ORGANIZATION_NOT_FOUND })
  @ApiConflictResponse({ description: SLUG_TAKEN })
  async update(
    @CurrentUser() user: AuthenticatedUser,
    @Param('organizationId', ParseObjectIdPipe) organizationId: string,
    @Body() dto: UpdateOrganizationDto,
    @Req() req: AuthRequest,
  ): Promise<OrganizationResponse> {
    const updated = await this.organizations.updateOrganization(
      organizationId.toLowerCase(),
      toUpdateOrganizationInput(dto),
      auditContextOf(user, req),
    );
    return toOrganizationResponse(updated);
  }

  @Post(':organizationId/memberships')
  @PlatformRoles(PLATFORM_ROLES.SUPER_ADMIN)
  @ApiParam({ name: 'organizationId', description: 'ObjectId of the organization.' })
  @ApiCreatedResponse({ type: MembershipResponseDto })
  @ApiBadRequestResponse({ description: ROLE_REJECTED })
  @ApiForbiddenResponse({ description: NOT_SUPER_ADMIN })
  @ApiNotFoundResponse({ description: `${ORGANIZATION_NOT_FOUND} USER_NOT_FOUND: no account with \`userId\`.` })
  @ApiConflictResponse({
    description:
      'USER_INACTIVE: the account is deactivated. MEMBERSHIP_EXISTS: the account already has this role and scope here.',
  })
  async addMembership(
    @CurrentUser() user: AuthenticatedUser,
    @Param('organizationId', ParseObjectIdPipe) organizationId: string,
    @Body() dto: CreateMembershipDto,
    @Req() req: AuthRequest,
  ): Promise<MembershipResponse> {
    const created = await this.organizations.addMembership(
      organizationId.toLowerCase(),
      toCreateMembershipInput(dto),
      auditContextOf(user, req),
    );
    return toMembershipResponse(created);
  }

  @Delete(':organizationId/memberships/:membershipId')
  @PlatformRoles(PLATFORM_ROLES.SUPER_ADMIN)
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiParam({ name: 'organizationId', description: 'ObjectId of the organization.' })
  @ApiParam({ name: 'membershipId', description: 'ObjectId of the membership.' })
  @ApiNoContentResponse()
  @ApiBadRequestResponse({ description: VALIDATION_FAILED })
  @ApiForbiddenResponse({ description: NOT_SUPER_ADMIN })
  @ApiNotFoundResponse({ description: 'MEMBERSHIP_NOT_FOUND: no membership with this id in this organization.' })
  removeMembership(
    @CurrentUser() user: AuthenticatedUser,
    @Param('organizationId', ParseObjectIdPipe) organizationId: string,
    @Param('membershipId', ParseObjectIdPipe) membershipId: string,
    @Req() req: AuthRequest,
  ): Promise<void> {
    return this.organizations.removeMembership(organizationId.toLowerCase(), membershipId, auditContextOf(user, req));
  }

  @Get(':organizationId/memberships')
  @OrganizationAdmin()
  @ApiParam({ name: 'organizationId', description: 'ObjectId of the organization.' })
  @ApiPaginatedResponse(MembershipResponseDto)
  @ApiBadRequestResponse({ description: VALIDATION_FAILED })
  @ApiForbiddenResponse({ description: NOT_ADMIN })
  @ApiNotFoundResponse({ description: ORGANIZATION_NOT_FOUND })
  async findMemberships(
    @CurrentOrganizationId() organizationId: string,
    @Query() query: PaginationQueryDto,
  ): Promise<PaginatedResponse<MembershipResponse>> {
    const page = await this.organizations.listMemberships(organizationId, { page: query.page, limit: query.limit });
    return { ...page, items: page.items.map(toMembershipResponse) };
  }

  @Get(':organizationId/members')
  @PlatformRoles(PLATFORM_ROLES.SUPER_ADMIN)
  @Header('Cache-Control', 'no-store')
  @ApiParam({ name: 'organizationId', description: 'ObjectId of the organization.' })
  @ApiPaginatedResponse(MembershipWithAccountResponseDto)
  @ApiBadRequestResponse({ description: VALIDATION_FAILED })
  @ApiForbiddenResponse({ description: NOT_SUPER_ADMIN })
  @ApiNotFoundResponse({ description: ORGANIZATION_NOT_FOUND })
  async findMembers(
    @Param('organizationId', ParseObjectIdPipe) organizationId: string,
    @Query() query: PaginationQueryDto,
  ): Promise<PaginatedResponse<MembershipWithAccountResponse>> {
    const page = await this.organizations.listMembershipsWithAccounts(organizationId.toLowerCase(), {
      page: query.page,
      limit: query.limit,
    });
    return { ...page, items: page.items.map(toMembershipWithAccountResponse) };
  }
}
