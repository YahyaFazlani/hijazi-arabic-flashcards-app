import { describe, expect, it } from 'vitest';
import { extraItems, isDue, isNew, NEW_PER_DAY, planToday, studyItems, todayQueue, withRetry } from '../src/queue.ts';
import { emptyState, itemKey } from '../src/scheduling.ts';
import type { Card, CardState, Direction, StudyItem } from '../src/types.ts';

/** Local time, because study days follow the device's timezone. */
const at = (day: number, hour = 12): string => new Date(2026, 1, day, hour).toISOString();
const now = new Date(at(10));
const card = (id: string, createdAt = at(1)): Card => ({
  id, deckId: 'd1', arabic: id, translit: '', english: '', exampleAr: '', exampleEn: '',
  acceptedAnswers: [], memoryCue: '', imageFile: '', source: 'app', createdAt, updatedAt: createdAt,
});
const cards = (prefix: string, n: number, createdAt?: string): Card[] =>
  Array.from({ length: n }, (_, i) => card(`${prefix}${i}`, createdAt));
/** Practised before today, next due at `dueAt`. */
const seen = (cardId: string, dueAt: string, direction: Direction = 'ar_en', reviewed = at(2)): CardState => ({
  ...emptyState(cardId, direction), due: dueAt, reps: 1, firstReview: reviewed, lastReview: reviewed,
});
const keyed = (states: CardState[]) => new Map(states.map((s) => [itemKey(s.cardId, s.direction), s]));
const ids = (items: StudyItem[]): string[] => items.map((i) => i.card.id);
const keys = (items: StudyItem[]): string[] => items.map((i) => itemKey(i.card.id, i.direction));

describe('isDue', () => {
  it('is for practised items: new ones are counted separately', () => {
    expect(isDue(undefined, now)).toBe(false);
    expect(isNew(undefined)).toBe(true);
    expect(isNew(emptyState('n'))).toBe(true);
    expect(isNew(seen('a', at(9)))).toBe(false);
  });

  it('goes by study day: due later today is ready now, due tomorrow is not', () => {
    expect(isDue(seen('a', at(9)), now)).toBe(true);
    expect(isDue(seen('a', at(10, 23)), now)).toBe(true);
    expect(isDue(seen('a', at(11, 2)), now)).toBe(true);
    expect(isDue(seen('a', at(11, 5)), now)).toBe(false);
  });

  it('does not bring a word reviewed today forward', () => {
    expect(isDue(seen('a', at(10, 23), 'ar_en', at(10, 9)), now)).toBe(false);
  });
});

describe('planToday', () => {
  it('shuffles differently per seed and identically for the same seed', () => {
    const items = studyItems(cards('r', 12), 'ar_en');
    const states = keyed(items.map((i) => seen(i.card.id, at(9))));
    const order = (seed: number) => ids(planToday(items, states, now, seed).reviews);
    expect(order(1)).toEqual(order(1));
    expect(order(1)).not.toEqual(order(2));
    expect(order(1).sort()).toEqual(order(2).sort());
  });

  it('keeps the most overdue days first whatever the seed', () => {
    const items = studyItems([...cards('new', 4), ...cards('old', 4)], 'ar_en');
    const states = keyed(items.map((i) => seen(i.card.id, i.card.id.startsWith('old') ? at(5) : at(9))));
    for (const seed of [1, 2, 3]) {
      expect(ids(planToday(items, states, now, seed).reviews).slice(0, 4).every((id) => id.startsWith('old'))).toBe(true);
    }
  });

  it('limits new words per day, counting those already started today in any deck or direction', () => {
    const items = studyItems(cards('n', 40), 'ar_en');
    expect(planToday(items, new Map(), now).fresh).toHaveLength(NEW_PER_DAY);
    const started = keyed([
      seen('x', at(20), 'ar_en', at(10, 9)), seen('x', at(20), 'en_ar', at(10, 9)), seen('y', at(20), 'en_ar', at(10, 9)),
      seen('z', at(20), 'ar_en', at(9)),
    ]);
    expect(planToday(items, started, now).fresh).toHaveLength(NEW_PER_DAY - 2);
  });

  it('takes new words from the oldest day first', () => {
    const items = studyItems([...cards('late', 10, at(3)), ...cards('early', 10, at(1))], 'ar_en');
    expect(ids(planToday(items, new Map(), now, 7).fresh).every((id) => id.startsWith('early'))).toBe(true);
  });

  it('introduces one direction of a word a day, Arabic to English first', () => {
    const items = studyItems([card('a')], 'mixed');
    expect(keys(planToday(items, new Map(), now).fresh)).toEqual(['a:ar_en']);
    const practisedToday = keyed([seen('a', at(20), 'ar_en', at(10, 9))]);
    expect(planToday(items, practisedToday, now).fresh).toEqual([]);
    const practisedEarlier = keyed([seen('a', at(20))]);
    expect(keys(planToday(items, practisedEarlier, now).fresh)).toEqual(['a:en_ar']);
    const dueToday = keyed([seen('a', at(9))]);
    expect(planToday(items, dueToday, now).fresh).toEqual([]);
  });
});

describe('todayQueue', () => {
  it('spreads new words between reviews', () => {
    const reviews = studyItems(cards('r', 6), 'ar_en');
    const fresh = studyItems(cards('n', 2), 'ar_en');
    expect(ids(todayQueue({ reviews, fresh }))).toEqual(['r0', 'r1', 'n0', 'r2', 'r3', 'n1', 'r4', 'r5']);
  });

  it('works with only new words or nothing', () => {
    expect(ids(todayQueue({ reviews: [], fresh: studyItems(cards('n', 2), 'ar_en') }))).toEqual(['n0', 'n1']);
    expect(todayQueue({ reviews: [], fresh: [] })).toEqual([]);
  });

  it('keeps the two directions of a word apart', () => {
    const queue = ids(todayQueue({ reviews: studyItems(cards('r', 8), 'mixed'), fresh: [] }));
    expect(queue).toHaveLength(16);
    queue.forEach((id, i) => expect(queue.slice(i + 1, i + 6)).not.toContain(id));
  });
});

describe('extraItems', () => {
  it('offers more new words first, then words closest to due', () => {
    const items = studyItems([...cards('n', 12), card('soon'), card('far')], 'ar_en');
    const states = keyed([seen('soon', at(12)), seen('far', at(25))]);
    const more = extraItems(items, states, now)!;
    expect(more.kind).toBe('new');
    expect(more.items).toHaveLength(10);
    const ahead = extraItems(studyItems([card('far'), card('soon')], 'ar_en'), states, now)!;
    expect(ahead.kind).toBe('ahead');
    expect(ids(ahead.items)).toEqual(['soon', 'far']);
  });

  it('never repeats a word practised today in the same direction', () => {
    const states = keyed([seen('a', at(15), 'ar_en', at(10, 9))]);
    expect(extraItems(studyItems([card('a')], 'ar_en'), states, now)).toBeNull();
    expect(keys(extraItems(studyItems([card('a')], 'en_ar'), states, now)!.items)).toEqual(['a:en_ar']);
  });
});

describe('withRetry', () => {
  const q = ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((id) => ({ card: card(id), direction: 'ar_en' as const }));
  const names = (list: StudyItem[]) => ids(list).join('');

  it('puts a forgotten item back after the gap', () => {
    expect(names(withRetry(q, 1, q[0]!, 3))).toBe('abcdaefg');
  });

  it('goes to the end when fewer cards remain than the gap', () => {
    expect(names(withRetry(q.slice(0, 3), 1, q[0]!, 5))).toBe('abca');
  });

  it('keeps a single later copy', () => {
    expect(names(withRetry(q, 1, q[4]!, 2))).toBe('abcedfg');
  });
});
