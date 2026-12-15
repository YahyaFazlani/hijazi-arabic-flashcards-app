import { itemKey } from './scheduling.ts';
import type { Card, CardState, Direction, PracticeMode, StudyItem } from './types.ts';

/** How many due items to show before mixing in one new item. */
const DUE_PER_NEW = 4;

/** An item needs practice when it's new (never reviewed in that direction) or its due time has passed. */
export function isDue(state: CardState | undefined, now: Date): boolean {
  const due = state?.due ?? null;
  return due === null || due <= now.toISOString();
}

/** The directions a practice mode asks. */
export const directionsFor = (mode: PracticeMode): Direction[] => (mode === 'mixed' ? ['ar_en', 'en_ar'] : [mode]);

/** Every word in every direction the mode asks. */
export function studyItems(cards: readonly Card[], mode: PracticeMode): StudyItem[] {
  const directions = directionsFor(mode);
  return cards.flatMap((card) => directions.map((direction) => ({ card, direction })));
}

/**
 * Orders items for a practice session. Never returns an empty list while items exist:
 * due items (most overdue first) with new ones mixed in, then the rest of the new ones,
 * then not-yet-due items closest to due. `states` is keyed by itemKey(cardId, direction).
 */
export function buildQueue(
  items: readonly StudyItem[],
  states: ReadonlyMap<string, CardState>,
  now: Date,
): StudyItem[] {
  const nowIso = now.toISOString();
  const dueOf = (i: StudyItem): string | null => states.get(itemKey(i.card.id, i.direction))?.due ?? null;

  const fresh = items.filter((i) => dueOf(i) === null)
    .sort((a, b) => a.card.createdAt.localeCompare(b.card.createdAt) || a.direction.localeCompare(b.direction));
  const seen = items.filter((i) => dueOf(i) !== null).sort((a, b) => dueOf(a)!.localeCompare(dueOf(b)!));
  const due = seen.filter((i) => dueOf(i)! <= nowIso);
  const later = seen.filter((i) => dueOf(i)! > nowIso);

  const mixed: StudyItem[] = [];
  let n = 0;
  for (const item of due) {
    mixed.push(item);
    if (++n % DUE_PER_NEW === 0 && fresh.length > 0) mixed.push(fresh.shift()!);
  }
  return [...mixed, ...fresh, ...later];
}

/** How many other cards come between a forgotten word and its second try in the same run. */
export const RETRY_GAP = 5;

/**
 * What a practice run still has to show: buildQueue's order without the items this run is finished
 * with (`done`, keyed by itemKey). Not-yet-due items only join when practising ahead, so a run
 * ends at "all caught up" instead of cycling back to words that were just answered.
 */
export function sessionQueue(
  items: readonly StudyItem[],
  states: ReadonlyMap<string, CardState>,
  now: Date,
  done: ReadonlySet<string>,
  ahead: boolean,
): StudyItem[] {
  return buildQueue(items, states, now).filter((i) => {
    const key = itemKey(i.card.id, i.direction);
    return !done.has(key) && (ahead || isDue(states.get(key), now));
  });
}

/**
 * Puts a forgotten item back into the queue `gap` cards after position `from`, or at the end when
 * fewer remain. Any later copy of it is dropped so it comes back exactly once.
 */
export function withRetry(queue: readonly StudyItem[], from: number, item: StudyItem, gap = RETRY_GAP): StudyItem[] {
  const key = itemKey(item.card.id, item.direction);
  const head = queue.slice(0, from);
  const rest = queue.slice(from).filter((i) => itemKey(i.card.id, i.direction) !== key);
  return [...head, ...rest.slice(0, gap), item, ...rest.slice(gap)];
}
