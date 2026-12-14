import { describe, expect, it } from 'vitest';
import { buildQueue, isDue, studyItems } from '../src/queue.ts';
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
