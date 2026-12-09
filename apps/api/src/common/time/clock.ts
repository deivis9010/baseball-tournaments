import { Injectable } from '@nestjs/common';

/**
 * The current time. Code that depends on time (token expiry, lockouts, links) injects `Clock` instead
 * of calling `new Date()`, so tests can set and advance it (`test/helpers/fake-clock.ts`).
 * An abstract class and not an interface, because it is also the injection token.
 */
export abstract class Clock {
  abstract now(): Date;
}

/** The real clock of the process. */
@Injectable()
export class SystemClock extends Clock {
  now(): Date {
    return new Date();
  }
}
