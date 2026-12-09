import { Global, Module } from '@nestjs/common';
import { Clock, SystemClock } from './clock';

/** Provides `Clock` (the system clock) to every module. Tests override it with a fake clock. */
@Global()
@Module({
  providers: [{ provide: Clock, useClass: SystemClock }],
  exports: [Clock],
})
export class ClockModule {}
