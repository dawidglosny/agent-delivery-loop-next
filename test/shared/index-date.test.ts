import { describe, expect, it } from 'vitest';
import { indexDate, isIndexDate, localDay } from '../../src/shared/index-date';

// Jira's property index drops a `date` value with milliseconds (QA H2, checked live on KAN-35).
describe('index dates', () => {
  it('writes UTC to the second', () => {
    expect(indexDate('2026-12-19T23:36:47.591Z')).toBe('2026-12-19T23:36:47Z');
    expect(indexDate(new Date('2026-12-20T00:30:00+01:00'))).toBe('2026-12-19T23:30:00Z');
    expect(indexDate('2026-12-19T23:36:47Z')).toBe('2026-12-19T23:36:47Z');
  });

  it('never throws on a value that is not a date', () => {
    expect(indexDate('x')).toBe('x');
  });

  it('tells older millisecond values apart', () => {
    expect(isIndexDate('2026-12-19T23:36:47Z')).toBe(true);
    expect(isIndexDate('2026-12-19T23:36:47.591Z')).toBe(false);
    expect(isIndexDate(undefined)).toBe(false);
  });
});

describe('local day', () => {
  it('formats in the viewer time zone and falls back on a bad value', () => {
    const iso = '2026-12-19T23:30:00Z';
    const d = new Date(iso);
    expect(localDay(iso)).toBe(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`);
    expect(localDay('garbage')).toBe('garbage');
  });
});
