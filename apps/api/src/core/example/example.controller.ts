import type { ExampleResponse, PaginatedResponse } from '@baseball-tournaments/contracts/core';
import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Patch, Post, Query } from '@nestjs/common';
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
import { OrganizationAdmin, OrganizationMember } from '../auth/decorators/access-policy.decorators';
import { CurrentOrganizationId } from '../auth/decorators/current-user.decorator';
import { CreateExampleDto, toCreateExampleInput } from './dto/create-example.dto';
import { ExampleResponseDto } from './dto/example-response.dto';
import { toUpdateExampleInput, UpdateExampleDto } from './dto/update-example.dto';
import { EXAMPLE_ROUTE } from './example.constants';
import { ExampleService } from './example.service';

const VALIDATION_FAILED = 'VALIDATION_FAILED: invalid body, query, organization id or id (`details.fields`).';
const NOT_FOUND = 'EXAMPLE_NOT_FOUND: no example with this id in this organization.';
const NAME_TAKEN = 'EXAMPLE_NAME_TAKEN: another example of this organization already has this name.';
const UNAUTHENTICATED = 'UNAUTHENTICATED: missing, invalid, expired or revoked access token.';
const READ_FORBIDDEN = 'FORBIDDEN: not a member of this organization. PASSWORD_CHANGE_REQUIRED: change it first.';
const WRITE_FORBIDDEN = 'FORBIDDEN: no admin role in this organization. PASSWORD_CHANGE_REQUIRED: change it first.';

/**
 * CRUD of the reference `example` resource under `/api/organizations/:organizationId/examples`.
 * HTTP only: the global ValidationPipe validates the DTOs, `ParseObjectIdPipe` the ids, and the
 * controller maps each DTO to the service input (`toCreateExampleInput` / `toUpdateExampleInput`), so
 * the service never sees a DTO class.
 *
 * Access (deny by default, every route declares one policy): members of the organization read
 * (`@OrganizationMember()`), its admins write (`@OrganizationAdmin()`); a super admin passes both. The
 * guard has already checked `:organizationId`; `@CurrentOrganizationId()` hands it to the service,
 * which filters every query by it, so an example of another organization answers 404.
 */
@ApiTags('examples')
@ApiBearerAuth()
@ApiParam({ name: 'organizationId', description: 'ObjectId of the organization.' })
@ApiUnauthorizedResponse({ description: UNAUTHENTICATED })
@Controller(EXAMPLE_ROUTE)
export class ExampleController {
  constructor(private readonly exampleService: ExampleService) {}

  @Post()
  @OrganizationAdmin()
  @ApiCreatedResponse({ type: ExampleResponseDto })
  @ApiBadRequestResponse({ description: VALIDATION_FAILED })
  @ApiForbiddenResponse({ description: WRITE_FORBIDDEN })
  @ApiConflictResponse({ description: NAME_TAKEN })
  create(@CurrentOrganizationId() organizationId: string, @Body() dto: CreateExampleDto): Promise<ExampleResponse> {
    return this.exampleService.create(organizationId, toCreateExampleInput(dto));
  }

  @Get()
  @OrganizationMember()
  @ApiPaginatedResponse(ExampleResponseDto)
  @ApiBadRequestResponse({ description: VALIDATION_FAILED })
  @ApiForbiddenResponse({ description: READ_FORBIDDEN })
  findPage(
    @CurrentOrganizationId() organizationId: string,
    @Query() query: PaginationQueryDto,
  ): Promise<PaginatedResponse<ExampleResponse>> {
    return this.exampleService.findPage(organizationId, { page: query.page, limit: query.limit });
  }

  @Get(':id')
  @OrganizationMember()
  @ApiParam({ name: 'id', description: 'ObjectId of the example.' })
  @ApiOkResponse({ type: ExampleResponseDto })
  @ApiBadRequestResponse({ description: VALIDATION_FAILED })
  @ApiForbiddenResponse({ description: READ_FORBIDDEN })
  @ApiNotFoundResponse({ description: NOT_FOUND })
  findById(
    @CurrentOrganizationId() organizationId: string,
    @Param('id', ParseObjectIdPipe) id: string,
  ): Promise<ExampleResponse> {
    return this.exampleService.findById(organizationId, id);
  }

  @Patch(':id')
  @OrganizationAdmin()
  @ApiParam({ name: 'id', description: 'ObjectId of the example.' })
  @ApiOkResponse({ type: ExampleResponseDto })
  @ApiBadRequestResponse({ description: `${VALIDATION_FAILED} A body without fields → \`atLeastOneField\`.` })
  @ApiForbiddenResponse({ description: WRITE_FORBIDDEN })
  @ApiNotFoundResponse({ description: NOT_FOUND })
  @ApiConflictResponse({ description: NAME_TAKEN })
  update(
    @CurrentOrganizationId() organizationId: string,
    @Param('id', ParseObjectIdPipe) id: string,
    @Body() dto: UpdateExampleDto,
  ): Promise<ExampleResponse> {
    return this.exampleService.update(organizationId, id, toUpdateExampleInput(dto));
  }

  @Delete(':id')
  @OrganizationAdmin()
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiParam({ name: 'id', description: 'ObjectId of the example.' })
  @ApiNoContentResponse()
  @ApiBadRequestResponse({ description: VALIDATION_FAILED })
  @ApiForbiddenResponse({ description: WRITE_FORBIDDEN })
  @ApiNotFoundResponse({ description: NOT_FOUND })
  delete(@CurrentOrganizationId() organizationId: string, @Param('id', ParseObjectIdPipe) id: string): Promise<void> {
    return this.exampleService.delete(organizationId, id);
  }
}
