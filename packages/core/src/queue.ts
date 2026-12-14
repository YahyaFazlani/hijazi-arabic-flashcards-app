import type { Card, CardState } from './types.ts';

/** How many due cards to show before mixing in one new card. */
const DUE_PER_NEW = 4;

/**
 * Orders cards for a practice session. Never returns an empty list while cards exist:
 * due cards (most overdue first) with new cards mixed in, then the rest of the new cards,
 * then not-yet-due cards closest to due.
 */
export function buildQueue(
  cards: readonly Card[],
  states: ReadonlyMap<string, CardState>,
  now: Date,
  deckId?: string,
): Card[] {
  const pool = deckId ? cards.filter((c) => c.deckId === deckId) : [...cards];
  const nowIso = now.toISOString();
  const dueOf = (c: Card): string | null => states.get(c.id)?.due ?? null;

  const fresh = pool.filter((c) => dueOf(c) === null).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const seen = pool.filter((c) => dueOf(c) !== null).sort((a, b) => dueOf(a)!.localeCompare(dueOf(b)!));
  const due = seen.filter((c) => dueOf(c)! <= nowIso);
  const later = seen.filter((c) => dueOf(c)! > nowIso);

  const mixed: Card[] = [];
  let n = 0;
  for (const card of due) {
    mixed.push(card);
    if (++n % DUE_PER_NEW === 0 && fresh.length > 0) mixed.push(fresh.shift()!);
  }
  return [...mixed, ...fresh, ...later];
}
