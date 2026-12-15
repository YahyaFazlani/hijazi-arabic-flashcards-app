import { describe, expect, it } from 'vitest';
import { daysUntil, studyDay } from '../src/studyDay.ts';

describe('studyDay', () => {
  it('runs from 4am to 4am, so after midnight still counts as the evening before', () => {
    const evening = studyDay(new Date(2026, 1, 10, 22));
    expect(evening.start).toBe(new Date(2026, 1, 10, 4).toISOString());
    expect(studyDay(new Date(2026, 1, 11, 1))).toEqual(evening);
    expect(studyDay(new Date(2026, 1, 11, 4)).start).toBe(evening.end);
  });

  it('counts study days, not 24-hour blocks', () => {
    const now = new Date(2026, 1, 10, 20);
    expect(daysUntil(new Date(2026, 1, 10, 23), now)).toBe(0);
    expect(daysUntil(new Date(2026, 1, 11, 9), now)).toBe(1);
    expect(daysUntil(new Date(2026, 1, 9, 9), now)).toBe(-1);
  });
});
