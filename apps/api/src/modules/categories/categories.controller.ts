import type { CategoryResponse } from '@baseball-tournaments/contracts/baseball';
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
import { CategoriesService } from './categories.service';
import { CategoryResponseDto, toCategoryResponse } from './dto/category-response.dto';
import { CreateCategoryDto, toCreateCategoryInput } from './dto/create-category.dto';
import { ListCategoriesQueryDto } from './dto/list-categories-query.dto';
import { toUpdateCategoryInput, UpdateCategoryDto } from './dto/update-category.dto';

/** Route of the resource, under the global prefix: `/api/organizations/:organizationId/categories`. */
export const CATEGORIES_ROUTE = 'organizations/:organizationId/categories';

const VALIDATION_FAILED = 'VALIDATION_FAILED: invalid body, query, organization id or id (`details.fields`).';
const NOT_FOUND = 'CATEGORY_NOT_FOUND: no category with this id in this league.';
const WRITE_NOT_FOUND = `${NOT_FOUND} ORGANIZATION_NOT_FOUND: no organization with this id.`;
const TAKEN = 'CATEGORY_NAME_TAKEN / CATEGORY_SLUG_TAKEN: another category of this league has this name or slug.';
const UNAUTHENTICATED = 'UNAUTHENTICATED: missing, invalid, expired or revoked access token.';
const READ_FORBIDDEN = 'FORBIDDEN: not a member of this organization. PASSWORD_CHANGE_REQUIRED: change it first.';
const WRITE_FORBIDDEN = 'FORBIDDEN: no admin role in this organization. PASSWORD_CHANGE_REQUIRED: change it first.';

/**
 * The league's category catalog under `/api/organizations/:organizationId/categories`. HTTP only: it
 * maps each DTO to the service input, passes the caller as the audit actor and maps records to
 * responses. Members read (`@OrganizationMember()`), the board writes (`@OrganizationAdmin()`); a
 * super admin passes both. The service filters every query by the route's organization.
 */
@ApiTags('categories')
@ApiBearerAuth()
@ApiParam({ name: 'organizationId', description: 'ObjectId of the organization (league).' })
@ApiUnauthorizedResponse({ description: UNAUTHENTICATED })
@Controller(CATEGORIES_ROUTE)
export class CategoriesController {
  constructor(private readonly categories: CategoriesService) {}

  @Post()
  @OrganizationAdmin()
  @ApiCreatedResponse({ type: CategoryResponseDto, description: 'The category starts active.' })
  @ApiBadRequestResponse({ description: VALIDATION_FAILED })
  @ApiForbiddenResponse({ description: WRITE_FORBIDDEN })
  @ApiNotFoundResponse({ description: 'ORGANIZATION_NOT_FOUND: no organization with this id.' })
  @ApiConflictResponse({ description: TAKEN })
  async create(
    @CurrentOrganizationId() organizationId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateCategoryDto,
    @Req() req: AuthRequest,
  ): Promise<CategoryResponse> {
    const created = await this.categories.create(organizationId, toCreateCategoryInput(dto), auditContextOf(user, req));
    return toCategoryResponse(created);
  }

  @Get()
  @OrganizationMember()
  @ApiPaginatedResponse(CategoryResponseDto)
  @ApiBadRequestResponse({ description: VALIDATION_FAILED })
  @ApiForbiddenResponse({ description: READ_FORBIDDEN })
  async findPage(
    @CurrentOrganizationId() organizationId: string,
    @Query() query: ListCategoriesQueryDto,
  ): Promise<PaginatedResponse<CategoryResponse>> {
    const page = await this.categories.findPage(
      organizationId,
      query.active === undefined ? {} : { active: query.active },
      { page: query.page, limit: query.limit },
    );
    return { ...page, items: page.items.map(toCategoryResponse) };
  }

  @Get(':id')
  @OrganizationMember()
  @ApiParam({ name: 'id', description: 'ObjectId of the category.' })
  @ApiOkResponse({ type: CategoryResponseDto })
  @ApiBadRequestResponse({ description: VALIDATION_FAILED })
  @ApiForbiddenResponse({ description: READ_FORBIDDEN })
  @ApiNotFoundResponse({ description: NOT_FOUND })
  async findById(
    @CurrentOrganizationId() organizationId: string,
    @Param('id', ParseObjectIdPipe) id: string,
  ): Promise<CategoryResponse> {
    return toCategoryResponse(await this.categories.findById(organizationId, id));
  }

  @Patch(':id')
  @OrganizationAdmin()
  @ApiParam({ name: 'id', description: 'ObjectId of the category.' })
  @ApiOkResponse({ type: CategoryResponseDto })
  @ApiBadRequestResponse({ description: `${VALIDATION_FAILED} A body without fields → \`atLeastOneField\`.` })
  @ApiForbiddenResponse({ description: WRITE_FORBIDDEN })
  @ApiNotFoundResponse({ description: WRITE_NOT_FOUND })
  @ApiConflictResponse({ description: TAKEN })
  async update(
    @CurrentOrganizationId() organizationId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseObjectIdPipe) id: string,
    @Body() dto: UpdateCategoryDto,
    @Req() req: AuthRequest,
  ): Promise<CategoryResponse> {
    const updated = await this.categories.update(
      organizationId,
      id,
      toUpdateCategoryInput(dto),
      auditContextOf(user, req),
    );
    return toCategoryResponse(updated);
  }

  @Delete(':id')
  @OrganizationAdmin()
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiParam({ name: 'id', description: 'ObjectId of the category.' })
  @ApiNoContentResponse()
  @ApiBadRequestResponse({ description: VALIDATION_FAILED })
  @ApiForbiddenResponse({ description: WRITE_FORBIDDEN })
  @ApiNotFoundResponse({ description: WRITE_NOT_FOUND })
  @ApiConflictResponse({ description: 'CATEGORY_IN_USE: a tournament references it; deactivate it instead.' })
  delete(
    @CurrentOrganizationId() organizationId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseObjectIdPipe) id: string,
    @Req() req: AuthRequest,
  ): Promise<void> {
    return this.categories.delete(organizationId, id, auditContextOf(user, req));
  }
}
