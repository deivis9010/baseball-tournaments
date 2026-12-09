import { Body, Controller, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import { IsString } from 'class-validator';
import { Public } from '../../src/common/decorators/public.decorator';
import { PaginationQueryDto } from '../../src/common/dto/pagination-query.dto';
import { ParseObjectIdPipe } from '../../src/common/pipes/parse-object-id.pipe';

export class FakeEchoDto {
  @IsString()
  name!: string;
}

/**
 * Test-only routes, so the error handling, validation and pipes of the real AppModule can be exercised.
 * Public (the whole controller), so these tests do not need a session.
 */
@Public()
@Controller('fake-echo')
export class FakeEchoController {
  @Post()
  @HttpCode(200)
  echo(@Body() body: FakeEchoDto): FakeEchoDto {
    return body;
  }

  @Get('fail')
  fail(): never {
    throw new Error('fake internal detail');
  }

  @Get('page')
  page(@Query() query: PaginationQueryDto): PaginationQueryDto {
    return query;
  }

  @Get('items/:itemId')
  item(@Param('itemId', ParseObjectIdPipe) itemId: string): { itemId: string } {
    return { itemId };
  }
}
