import { describe, expect, it } from '@jest/globals';
import { Test } from '@nestjs/testing';
import { Clock, SystemClock } from '../../../../src/common/time/clock';
import { ClockModule } from '../../../../src/common/time/clock.module';
import { FAKE_CLOCK_START, FakeClock } from '../../../helpers/fake-clock';

describe('SystemClock', () => {
  it('returns the current time', () => {
    const before = Date.now();

    const now = new SystemClock().now().getTime();

    expect(now).toBeGreaterThanOrEqual(before);
    expect(now).toBeLessThanOrEqual(Date.now());
  });
});

describe('ClockModule', () => {
  it('provides the system clock as Clock', async () => {
    const moduleRef = await Test.createTestingModule({ imports: [ClockModule] }).compile();

    const clock = moduleRef.get(Clock);

    expect(clock).toBeInstanceOf(SystemClock);
  });

  it('lets a test replace Clock with a fake one', async () => {
    const fakeClock = new FakeClock();
    const moduleRef = await Test.createTestingModule({ imports: [ClockModule] })
      .overrideProvider(Clock)
      .useValue(fakeClock)
      .compile();

    const clock = moduleRef.get(Clock);

    expect(clock.now()).toEqual(FAKE_CLOCK_START);
  });
});

describe('FakeClock', () => {
  it('starts at the fixed start date by default', () => {
    const clock = new FakeClock();

    expect(clock.now()).toEqual(FAKE_CLOCK_START);
  });

  it('starts at the given date', () => {
    const start = new Date('2026-03-01T00:00:00.000Z');

    const clock = new FakeClock(start);

    expect(clock.now()).toEqual(start);
  });

  it('moves only when advanced', () => {
    const clock = new FakeClock();

    clock.advanceMs(15 * 60 * 1000);

    expect(clock.now()).toEqual(new Date('2026-01-15T12:15:00.000Z'));
  });

  it('jumps to a set date', () => {
    const clock = new FakeClock();
    const target = new Date('2026-02-01T08:00:00.000Z');

    clock.set(target);

    expect(clock.now()).toEqual(target);
  });

  it('is not moved by mutating a returned date or the start date', () => {
    const start = new Date(FAKE_CLOCK_START.getTime());
    const clock = new FakeClock(start);

    clock.now().setFullYear(2000);
    start.setFullYear(2000);

    expect(clock.now()).toEqual(FAKE_CLOCK_START);
  });
});
