import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Patch, Post, Query } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiParam,
  ApiTags,
} from '@nestjs/swagger';
import type { PaginatedResponse } from '../../common/dto/paginated-response';
import { ApiPaginatedResponse } from '../../common/decorators/api-paginated-response.decorator';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto';
import { ParseObjectIdPipe } from '../../common/pipes/parse-object-id.pipe';
import { CreateExampleDto, toCreateExampleInput } from './dto/create-example.dto';
import { type ExampleResponse, ExampleResponseDto } from './dto/example-response.dto';
import { toUpdateExampleInput, UpdateExampleDto } from './dto/update-example.dto';
import { EXAMPLE_ROUTE } from './example.constants';
import { ExampleService } from './example.service';

const VALIDATION_FAILED = 'VALIDATION_FAILED: invalid body, query or id (`details.fields`).';
const NOT_FOUND = 'EXAMPLE_NOT_FOUND: no example with this id.';
const NAME_TAKEN = 'EXAMPLE_NAME_TAKEN: another example already has this name.';

/**
 * CRUD of the reference `example` resource under `/api/examples`. HTTP only: the global
 * ValidationPipe validates the DTOs, `ParseObjectIdPipe` the ids, and the controller maps each DTO to
 * the service input (`toCreateExampleInput` / `toUpdateExampleInput`), so the service never sees a
 * DTO class.
 *
 * TODO(H6): session guard, roles, organization membership (another organization's example → 404).
 */
@ApiTags('examples')
@Controller(EXAMPLE_ROUTE)
export class ExampleController {
  constructor(private readonly exampleService: ExampleService) {}

  @Post()
  @ApiCreatedResponse({ type: ExampleResponseDto })
  @ApiBadRequestResponse({ description: VALIDATION_FAILED })
  @ApiConflictResponse({ description: NAME_TAKEN })
  create(@Body() dto: CreateExampleDto): Promise<ExampleResponse> {
    return this.exampleService.create(toCreateExampleInput(dto));
  }

  @Get()
  @ApiPaginatedResponse(ExampleResponseDto)
  @ApiBadRequestResponse({ description: VALIDATION_FAILED })
  findPage(@Query() query: PaginationQueryDto): Promise<PaginatedResponse<ExampleResponse>> {
    return this.exampleService.findPage({ page: query.page, limit: query.limit });
  }

  @Get(':id')
  @ApiParam({ name: 'id', description: 'ObjectId of the example.' })
  @ApiOkResponse({ type: ExampleResponseDto })
  @ApiBadRequestResponse({ description: VALIDATION_FAILED })
  @ApiNotFoundResponse({ description: NOT_FOUND })
  findById(@Param('id', ParseObjectIdPipe) id: string): Promise<ExampleResponse> {
    return this.exampleService.findById(id);
  }

  @Patch(':id')
  @ApiParam({ name: 'id', description: 'ObjectId of the example.' })
  @ApiOkResponse({ type: ExampleResponseDto })
  @ApiBadRequestResponse({ description: `${VALIDATION_FAILED} A body without fields → \`atLeastOneField\`.` })
  @ApiNotFoundResponse({ description: NOT_FOUND })
  @ApiConflictResponse({ description: NAME_TAKEN })
  update(@Param('id', ParseObjectIdPipe) id: string, @Body() dto: UpdateExampleDto): Promise<ExampleResponse> {
    return this.exampleService.update(id, toUpdateExampleInput(dto));
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiParam({ name: 'id', description: 'ObjectId of the example.' })
  @ApiNoContentResponse()
  @ApiBadRequestResponse({ description: VALIDATION_FAILED })
  @ApiNotFoundResponse({ description: NOT_FOUND })
  delete(@Param('id', ParseObjectIdPipe) id: string): Promise<void> {
    return this.exampleService.delete(id);
  }
}
