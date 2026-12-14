import { describe, expect, it } from 'vitest';
import { buildQueue } from '../src/queue.ts';
import { emptyState } from '../src/scheduling.ts';
import type { Card, CardState } from '../src/types.ts';

const card = (id: string, deckId = 'd1', createdAt = '2026-01-01T00:00:00.000Z'): Card => ({
  id, deckId, arabic: id, translit: '', english: '', exampleAr: '', exampleEn: '',
  acceptedAnswers: [], source: 'app', createdAt, updatedAt: createdAt,
});
const due = (cardId: string, at: string): CardState => ({ ...emptyState(cardId), due: at, reps: 1 });
const now = new Date('2026-02-01T00:00:00.000Z');

describe('buildQueue', () => {
  it('puts the most overdue cards first, then new, then not-yet-due', () => {
    const cards = [card('later'), card('new'), card('due2'), card('due1')];
    const states = new Map([
      ['due1', due('due1', '2026-01-10T00:00:00.000Z')],
      ['due2', due('due2', '2026-01-20T00:00:00.000Z')],
      ['later', due('later', '2026-03-01T00:00:00.000Z')],
    ]);
    expect(buildQueue(cards, states, now).map((c) => c.id)).toEqual(['due1', 'due2', 'new', 'later']);
  });

  it('mixes one new card in after every four due cards', () => {
    const dueCards = ['a', 'b', 'c', 'd', 'e'].map((id) => card(id));
    const states = new Map(dueCards.map((c, i) => [c.id, due(c.id, `2026-01-0${i + 1}T00:00:00.000Z`)]));
    const ids = buildQueue([...dueCards, card('n1'), card('n2')], states, now).map((c) => c.id);
    expect(ids).toEqual(['a', 'b', 'c', 'd', 'n1', 'e', 'n2']);
  });

  it('never runs dry while cards exist (nothing due)', () => {
    const states = new Map([['x', due('x', '2026-05-01T00:00:00.000Z')]]);
    expect(buildQueue([card('x')], states, now)).toHaveLength(1);
  });

  it('limits to one deck when given', () => {
    const ids = buildQueue([card('a', 'd1'), card('b', 'd2')], new Map(), now, 'd2').map((c) => c.id);
    expect(ids).toEqual(['b']);
  });
});
