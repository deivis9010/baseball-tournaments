import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { ExampleController } from './example.controller';
import { ExampleRepository } from './example.repository';
import { ExampleService } from './example.service';
import { Example, ExampleSchema } from './schemas/example.schema';

/**
 * Reference module of the layered pattern (`/new-module` copies it): controller → service →
 * repository → schema. AppModule imports it only outside production (`EXAMPLE_MODULE_NODE_ENVS`).
 */
@Module({
  imports: [MongooseModule.forFeature([{ name: Example.name, schema: ExampleSchema }])],
  controllers: [ExampleController],
  providers: [ExampleRepository, ExampleService],
  exports: [ExampleRepository, ExampleService],
})
export class ExampleModule {}
