import { describe, expect, it } from 'vitest';
import { formatDateTime, utcToZonedLocal, zonedLocalToUtc, zoneOffsetMs } from '../zoned';

describe('school time zone conversion (store UTC, show local)', () => {
  it('Kampala is three hours ahead of UTC all year', () => {
    expect(zoneOffsetMs(new Date('2027-01-15T00:00:00Z'), 'Africa/Kampala')).toBe(3 * 3600_000);
    expect(zoneOffsetMs(new Date('2027-07-15T00:00:00Z'), 'Africa/Kampala')).toBe(3 * 3600_000);
  });

  it('turns a Kampala wall-clock time into UTC and back', () => {
    const utc = zonedLocalToUtc('2027-01-15T09:30', 'Africa/Kampala');
    expect(utc?.toISOString()).toBe('2027-01-15T06:30:00.000Z');
    expect(utcToZonedLocal(utc!, 'Africa/Kampala')).toBe('2027-01-15T09:30');
  });

  it('crosses midnight correctly', () => {
    expect(zonedLocalToUtc('2027-03-01T01:00', 'Africa/Kampala')?.toISOString()).toBe(
      '2027-02-28T22:00:00.000Z',
    );
  });

  it('handles zones with daylight saving on both sides of the change', () => {
    expect(zonedLocalToUtc('2027-01-10T12:00', 'Europe/London')?.toISOString()).toBe(
      '2027-01-10T12:00:00.000Z',
    );
    expect(zonedLocalToUtc('2027-07-10T12:00', 'Europe/London')?.toISOString()).toBe(
      '2027-07-10T11:00:00.000Z',
    );
  });

  it.each(['', '2027-02-30T10:00', '2027-01-15 09:30', '2027-01-15T25:00', 'tomorrow'])(
    'rejects %s',
    (input) => expect(zonedLocalToUtc(input, 'Africa/Kampala')).toBeNull(),
  );

  it('formats instants in the school zone for labels', () => {
    expect(formatDateTime('2027-01-15T06:30:00Z', 'Africa/Kampala')).toBe('15 Jan 2027, 9:30 am');
  });
});
