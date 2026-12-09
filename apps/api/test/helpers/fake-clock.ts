import { Clock } from '../../src/common/time/clock';

/** Fixed start of a FakeClock, so tests do not depend on the real date. */
export const FAKE_CLOCK_START = new Date('2026-01-15T12:00:00.000Z');

/** A clock that only moves when the test says so. Replaces `Clock` in unit and e2e tests. */
export class FakeClock extends Clock {
  private current: Date;

  constructor(start: Date = FAKE_CLOCK_START) {
    super();
    this.current = new Date(start.getTime());
  }

  /** A copy, so the caller cannot move the clock by mutating the result. */
  now(): Date {
    return new Date(this.current.getTime());
  }

  set(date: Date): void {
    this.current = new Date(date.getTime());
  }

  advanceMs(ms: number): void {
    this.current = new Date(this.current.getTime() + ms);
  }
}
