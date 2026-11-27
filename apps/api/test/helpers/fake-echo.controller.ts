import { Body, Controller, Get, HttpCode, Post } from '@nestjs/common';
import { IsString } from 'class-validator';

export class FakeEchoDto {
  @IsString()
  name!: string;
}

/** Test-only route with a JSON body, so the error handling of the real AppModule can be exercised. */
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
}
