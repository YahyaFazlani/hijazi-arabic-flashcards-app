import { describe, expect, it } from 'vitest';
import { buildQueue, isDue, sessionQueue, studyItems, withRetry } from '../src/queue.ts';
import { emptyState, itemKey } from '../src/scheduling.ts';
import type { Card, CardState, Direction } from '../src/types.ts';

const card = (id: string, deckId = 'd1', createdAt = '2026-01-01T00:00:00.000Z'): Card => ({
  id, deckId, arabic: id, translit: '', english: '', exampleAr: '', exampleEn: '',
  acceptedAnswers: [], source: 'app', createdAt, updatedAt: createdAt,
});
const due = (cardId: string, at: string, direction: Direction = 'ar_en'): CardState => ({ ...emptyState(cardId, direction), due: at, reps: 1 });
/** States keyed the way buildQueue reads them. */
const keyed = (states: CardState[]) => new Map(states.map((st) => [itemKey(st.cardId, st.direction), st]));
const ids = (cards: Card[], states: Map<string, CardState>, mode: 'ar_en' | 'en_ar' | 'mixed' = 'ar_en') =>
  buildQueue(studyItems(cards, mode), states, now).map((i) => (mode === 'mixed' ? `${i.card.id}:${i.direction}` : i.card.id));
const now = new Date('2026-02-01T00:00:00.000Z');

describe('buildQueue', () => {
  it('puts the most overdue cards first, then new, then not-yet-due', () => {
    const cards = [card('later'), card('new'), card('due2'), card('due1')];
    const states = keyed([
      due('due1', '2026-01-10T00:00:00.000Z'),
      due('due2', '2026-01-20T00:00:00.000Z'),
      due('later', '2026-03-01T00:00:00.000Z'),
    ]);
    expect(ids(cards, states)).toEqual(['due1', 'due2', 'new', 'later']);
  });

  it('mixes one new card in after every four due cards', () => {
    const dueCards = ['a', 'b', 'c', 'd', 'e'].map((id) => card(id));
    const states = keyed(dueCards.map((c, i) => due(c.id, `2026-01-0${i + 1}T00:00:00.000Z`)));
    expect(ids([...dueCards, card('n1'), card('n2')], states)).toEqual(['a', 'b', 'c', 'd', 'n1', 'e', 'n2']);
  });

  it('never runs dry while cards exist (nothing due)', () => {
    expect(ids([card('x')], keyed([due('x', '2026-05-01T00:00:00.000Z')]))).toHaveLength(1);
  });

  it('schedules directions separately: learned one way is still new the other way', () => {
    const states = keyed([due('x', '2026-05-01T00:00:00.000Z', 'ar_en')]);
    expect(ids([card('x')], states, 'en_ar')).toEqual(['x']);
    expect(ids([card('x')], states, 'mixed')).toEqual(['x:en_ar', 'x:ar_en']);
  });
});

describe('isDue', () => {
  it('counts new and overdue cards, not future ones', () => {
    expect(isDue(undefined, now)).toBe(true);
    expect(isDue(emptyState('n'), now)).toBe(true);
    expect(isDue(due('a', '2026-01-10T00:00:00.000Z'), now)).toBe(true);
    expect(isDue(due('b', '2026-03-01T00:00:00.000Z'), now)).toBe(false);
  });
});

describe('sessionQueue', () => {
  const items = (cards: Card[]) => studyItems(cards, 'ar_en');
  const names = (q: { card: Card }[]) => q.map((i) => i.card.id);
  const cards = [card('due'), card('new'), card('later')];
  const states = keyed([due('due', '2026-01-10T00:00:00.000Z'), due('later', '2026-03-01T00:00:00.000Z')]);

  it('shows only due and new items until practising ahead', () => {
    expect(names(sessionQueue(items(cards), states, now, new Set(), false))).toEqual(['due', 'new']);
    expect(names(sessionQueue(items(cards), states, now, new Set(), true))).toEqual(['due', 'new', 'later']);
  });

  it('never brings back items the run is done with, even when practising ahead', () => {
    const done = new Set([itemKey('due', 'ar_en'), itemKey('later', 'ar_en')]);
    expect(names(sessionQueue(items(cards), states, now, done, true))).toEqual(['new']);
  });

  it('is empty once everything due has been answered: the run is caught up', () => {
    const done = new Set([itemKey('due', 'ar_en'), itemKey('new', 'ar_en')]);
    expect(sessionQueue(items(cards), states, now, done, false)).toEqual([]);
  });
});

describe('withRetry', () => {
  const q = ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((id) => ({ card: card(id), direction: 'ar_en' as const }));
  const names = (list: { card: Card }[]) => list.map((i) => i.card.id).join('');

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
