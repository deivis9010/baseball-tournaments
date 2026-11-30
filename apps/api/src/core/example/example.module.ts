import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { ExampleRepository } from './example.repository';
import { Example, ExampleSchema } from './schemas/example.schema';

// TODO(H2 Task 10): add the service and controller, then register the module in AppModule
// (disabled in production).

/** Reference module of the layered pattern (`/new-module` copies it). Schema and repository only for now. */
@Module({
  imports: [MongooseModule.forFeature([{ name: Example.name, schema: ExampleSchema }])],
  providers: [ExampleRepository],
  exports: [ExampleRepository],
})
export class ExampleModule {}
