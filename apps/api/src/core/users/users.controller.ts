import {
  type CreateUserResponse,
  type PaginatedResponse,
  PLATFORM_ROLES,
  type PasswordSetupLinkResponse,
  type UserResponse,
} from '@baseball-tournaments/contracts/core';
import { Body, Controller, Get, Header, Param, Patch, Post, Query, Req } from '@nestjs/common';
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
import type { AuthenticatedUser } from '../auth/authenticated-user';
import { PlatformRoles } from '../auth/decorators/access-policy.decorators';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import {
  PasswordSetupLinkResponseDto,
  toPasswordSetupLinkResponse,
} from '../auth/dto/password-setup-link-response.dto';
import { type AuthRequest, auditContextOf } from '../auth/request-context';
import { CreateUserDto, toCreateUserInput } from './dto/create-user.dto';
import { ListUsersQueryDto } from './dto/list-users-query.dto';
import { UpdateUserStatusDto } from './dto/update-user-status.dto';
import { CreateUserResponseDto, toCreateUserResponse, toUserResponse, UserResponseDto } from './dto/user-response.dto';
import { UserAdministrationService } from './user-administration.service';

const UNAUTHENTICATED = 'UNAUTHENTICATED: missing, invalid, expired or revoked access token.';
const FORBIDDEN = 'FORBIDDEN: not a super admin. PASSWORD_CHANGE_REQUIRED: change it first.';
const VALIDATION_FAILED = 'VALIDATION_FAILED: invalid body, query or id (`details.fields`).';
const NOT_FOUND = 'USER_NOT_FOUND: no account with this id.';

/**
 * Platform administration of accounts under `/api/users`. Only a super admin (`@PlatformRoles` on
 * the controller): an organization admin resetting a super admin's password would be a privilege
 * escalation. HTTP only: the controller maps the DTOs and passes the caller as the audit actor.
 *
 * The list carries emails, so it is sent with `Cache-Control: no-store` (no shared or browser cache).
 * The responses with a setup link carry the bare token once and `Cache-Control: no-store`; the web
 * builds `/reset-password#token=<token>`.
 */
@ApiTags('users')
@ApiBearerAuth()
@ApiUnauthorizedResponse({ description: UNAUTHENTICATED })
@ApiForbiddenResponse({ description: FORBIDDEN })
@PlatformRoles(PLATFORM_ROLES.SUPER_ADMIN)
@Controller('users')
export class UsersController {
  constructor(private readonly administration: UserAdministrationService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  @ApiPaginatedResponse(UserResponseDto)
  @ApiBadRequestResponse({ description: VALIDATION_FAILED })
  async findPage(@Query() query: ListUsersQueryDto): Promise<PaginatedResponse<UserResponse>> {
    const page = await this.administration.listUsers(
      { page: query.page, limit: query.limit },
      query.email === undefined ? {} : { emailPrefix: query.email },
    );
    return { ...page, items: page.items.map(toUserResponse) };
  }

  @Post()
  @Header('Cache-Control', 'no-store')
  @ApiCreatedResponse({ type: CreateUserResponseDto, description: 'The account and its one-use invitation link.' })
  @ApiBadRequestResponse({ description: VALIDATION_FAILED })
  @ApiConflictResponse({ description: 'USER_EMAIL_TAKEN: another account has this email.' })
  async create(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateUserDto,
    @Req() req: AuthRequest,
  ): Promise<CreateUserResponse> {
    const created = await this.administration.createUser(toCreateUserInput(dto), auditContextOf(user, req));
    return toCreateUserResponse(created);
  }

  @Patch(':id/status')
  @ApiParam({ name: 'id', description: 'ObjectId of the account.' })
  @ApiOkResponse({ type: UserResponseDto, description: 'Deactivating ends every session of the account.' })
  @ApiBadRequestResponse({ description: VALIDATION_FAILED })
  @ApiNotFoundResponse({ description: NOT_FOUND })
  async setStatus(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseObjectIdPipe) id: string,
    @Body() dto: UpdateUserStatusDto,
    @Req() req: AuthRequest,
  ): Promise<UserResponse> {
    const updated = await this.administration.setStatus(id, dto.status, auditContextOf(user, req));
    return toUserResponse(updated);
  }

  @Post(':id/password-setup-links')
  @Header('Cache-Control', 'no-store')
  @ApiParam({ name: 'id', description: 'ObjectId of the account.' })
  @ApiCreatedResponse({
    type: PasswordSetupLinkResponseDto,
    description: 'A one-use reset link; the earlier unused links of the account stop working.',
  })
  @ApiBadRequestResponse({ description: VALIDATION_FAILED })
  @ApiNotFoundResponse({ description: NOT_FOUND })
  @ApiConflictResponse({ description: 'USER_INACTIVE: the account is deactivated; nothing is written.' })
  async createResetLink(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseObjectIdPipe) id: string,
    @Req() req: AuthRequest,
  ): Promise<PasswordSetupLinkResponse> {
    const link = await this.administration.createResetLink(id, auditContextOf(user, req));
    return toPasswordSetupLinkResponse(link);
  }
}
