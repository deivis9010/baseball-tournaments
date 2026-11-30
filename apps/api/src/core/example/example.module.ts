import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { ExampleRepository } from './example.repository';
import { ExampleService } from './example.service';
import { Example, ExampleSchema } from './schemas/example.schema';

// TODO(H2 Task 10): add the controller, then register the module in AppModule (disabled in production).

/** Reference module of the layered pattern (`/new-module` copies it). Schema, repository and service for now. */
@Module({
  imports: [MongooseModule.forFeature([{ name: Example.name, schema: ExampleSchema }])],
  providers: [ExampleRepository, ExampleService],
  exports: [ExampleRepository, ExampleService],
})
export class ExampleModule {}
