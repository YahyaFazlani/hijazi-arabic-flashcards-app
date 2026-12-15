import { describe, expect, it } from 'vitest';
import { replay, replayAll } from '../src/scheduling.ts';
import type { Review } from '../src/types.ts';

const r = (id: string, grade: Review['grade'], at: string, cardId = 'c1', direction: Review['direction'] = 'ar_en'): Review => ({
  id, cardId, grade, reviewedAt: at, source: 'app', direction,
});

describe('replay', () => {
  it('returns an empty state with no reviews', async () => {
    const s = await replay('c1', []);
    expect(s.due).toBeNull();
    expect(s.reps).toBe(0);
  });

  it('schedules Got it into the future and counts reps', async () => {
    const s = await replay('c1', [r('a', 'got_it', '2026-01-01T00:00:00.000Z')]);
    expect(s.reps).toBe(1);
    expect(s.due! > '2026-01-02T00:00:00.000Z').toBe(true);
  });

  it('rests a word for a day once recalled, even if it was missed a minute earlier', async () => {
    const s = await replay('c1', [
      r('a', 'forgot', '2026-01-01T09:00:00.000Z'),
      r('b', 'got_it', '2026-01-01T09:01:00.000Z'),
    ]);
    expect(s.due! >= '2026-01-02T09:01:00.000Z').toBe(true);
    expect(s.firstReview).toBe('2026-01-01T09:00:00.000Z');
  });

  it('keeps a missed word due until it is recalled', async () => {
    const s = await replay('c1', [
      r('a', 'got_it', '2026-01-01T09:00:00.000Z'),
      r('b', 'forgot', '2026-03-01T09:00:00.000Z'),
    ]);
    expect(s.due).toBe('2026-03-01T09:00:00.000Z');
  });

  it('counts a lapse when a learned card is forgotten', async () => {
    const s = await replay('c1', [
      r('a', 'got_it', '2026-01-01T00:00:00.000Z'),
      r('b', 'forgot', '2026-01-06T00:00:00.000Z'),
    ]);
    expect(s.lapses).toBe(1);
    expect(s.lastReview).toBe('2026-01-06T00:00:00.000Z');
  });

  it('is order independent, so merged logs from app and ChatGPT agree', async () => {
    const log = [
      r('a', 'got_it', '2026-01-01T00:00:00.000Z'),
      { ...r('b', 'forgot', '2026-01-06T00:00:00.000Z'), source: 'chatgpt' as const },
      r('c', 'got_it', '2026-01-06T01:00:00.000Z'),
    ];
    const forward = await replay('c1', log);
    const shuffled = await replay('c1', [log[2]!, log[0]!, log[1]!]);
    expect(shuffled).toEqual(forward);
  });

  it('ignores other cards reviews and replays many cards', async () => {
    const states = await replayAll(['c1', 'c2'], [
      r('a', 'got_it', '2026-01-01T00:00:00.000Z', 'c1'),
      r('b', 'got_it', '2026-01-01T00:00:00.000Z', 'c2'),
      r('c', 'got_it', '2026-01-05T00:00:00.000Z', 'c2'),
    ]);
    expect(states.get('c1')!.reps).toBe(1);
    expect(states.get('c2')!.reps).toBe(2);
  });

  it('schedules each direction on its own', async () => {
    const log = [
      r('a', 'got_it', '2026-01-01T00:00:00.000Z'),
      r('b', 'forgot', '2026-01-01T00:00:00.000Z', 'c1', 'en_ar'),
      r('c', 'forgot', '2026-01-02T00:00:00.000Z', 'c1', 'en_ar'),
    ];
    expect((await replay('c1', log)).reps).toBe(1);
    const reverse = await replay('c1', log, 'en_ar');
    expect(reverse.reps).toBe(2);
    expect(reverse.direction).toBe('en_ar');
    expect((await replayAll(['c1'], log, 'en_ar')).get('c1')!.reps).toBe(2);
  });
});
