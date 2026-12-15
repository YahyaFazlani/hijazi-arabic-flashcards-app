import { itemKey } from './scheduling.ts';
import { studyDay } from './studyDay.ts';
import type { Card, CardState, Direction, PracticeMode, StudyItem } from './types.ts';

/** How many new words to introduce a day, across decks and directions. Each one brings reviews for weeks. */
export const NEW_PER_DAY = 10;

/** How many more words "Keep going" adds at a time. */
const EXTRA_SIZE = 10;

/** How many other cards come between a forgotten word and its next try in the same run. */
export const RETRY_GAP = 5;

/** How far apart to keep the two directions of one word, since each gives away the other. */
const SIBLING_GAP = 5;

type States = ReadonlyMap<string, CardState>;

const keyOf = (i: StudyItem): string => itemKey(i.card.id, i.direction);
const siblingKey = (i: StudyItem): string => itemKey(i.card.id, i.direction === 'ar_en' ? 'en_ar' : 'ar_en');

/** Never practised in this direction. */
export const isNew = (state: CardState | undefined): boolean => (state?.due ?? null) === null;

/**
 * A practised item is due once its time has passed, or from the start of the study day that time falls in.
 * An item already reviewed today waits for its exact time, so it can't return early the same day.
 */
export function isDue(state: CardState | undefined, now: Date): boolean {
  const due = state?.due ?? null;
  if (due === null) return false;
  return due <= now.toISOString() || (due < studyDay(now).end && !reviewedToday(state, now));
}

const reviewedToday = (state: CardState | undefined, now: Date): boolean =>
  (state?.lastReview ?? '') >= studyDay(now).start;

/** The directions a practice mode asks. */
export const directionsFor = (mode: PracticeMode): Direction[] => (mode === 'mixed' ? ['ar_en', 'en_ar'] : [mode]);

/** Every word in every direction the mode asks. */
export function studyItems(cards: readonly Card[], mode: PracticeMode): StudyItem[] {
  const directions = directionsFor(mode);
  return cards.flatMap((card) => directions.map((direction) => ({ card, direction })));
}

/**
 * A repeatable random position for a key (FNV-1a, then mixed so similar keys land far apart). Sorting by it
 * shuffles differently per seed, yet re-planning with the same seed keeps the order.
 */
function rank(seed: number, key: string): number {
  let h = 0x811c9dc5 ^ seed;
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 0x01000193);
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}

/** Earliest study day first, shuffled within each day. */
function shuffledByDay(items: readonly StudyItem[], timeOf: (i: StudyItem) => string, seed: number): StudyItem[] {
  return items
    .map((item) => ({ item, day: studyDay(new Date(timeOf(item))).start, rank: rank(seed, keyOf(item)) }))
    .sort((a, b) => a.day.localeCompare(b.day) || a.rank - b.rank)
    .map((e) => e.item);
}

/** One direction per word, Arabic → English first: recognising a word is the easier step. */
function onePerWord(items: readonly StudyItem[]): StudyItem[] {
  const byWord = new Map<string, StudyItem>();
  for (const item of items) {
    if (!byWord.has(item.card.id) || item.direction === 'ar_en') byWord.set(item.card.id, item);
  }
  return [...byWord.values()];
}

/** New words already started today, in any deck or direction. */
function introducedToday(states: States, now: Date): number {
  const { start } = studyDay(now);
  return new Set([...states.values()].filter((s) => (s.firstReview ?? '') >= start).map((s) => s.cardId)).size;
}

/** What's left to practise today. */
export interface TodayPlan {
  reviews: StudyItem[];
  fresh: StudyItem[];
}

/**
 * Picks today's items. `states` is keyed by itemKey and must cover every deck, because the daily limit on new
 * words is shared. A new direction waits while the word's other direction is due or was practised today.
 */
export function planToday(items: readonly StudyItem[], states: States, now: Date, seed = 0): TodayPlan {
  const due = items.filter((i) => isDue(states.get(keyOf(i)), now));
  const dueWords = new Set(due.map((i) => i.card.id));
  const unseen = items.filter((i) =>
    isNew(states.get(keyOf(i))) && !dueWords.has(i.card.id) && !reviewedToday(states.get(siblingKey(i)), now));
  const room = Math.max(0, NEW_PER_DAY - introducedToday(states, now));
  return {
    reviews: shuffledByDay(due, (i) => states.get(keyOf(i))!.due!, seed),
    fresh: shuffledByDay(onePerWord(unseen), (i) => i.card.createdAt, seed).slice(0, room),
  };
}

/** Today's items in the order to show them: new words spread evenly between reviews. */
export function todayQueue({ reviews, fresh }: TodayPlan): StudyItem[] {
  const placed = [
    ...reviews.map((item, i) => ({ item, at: (i + 0.5) / reviews.length })),
    ...fresh.map((item, i) => ({ item, at: (i + 1) / (fresh.length + 1) })),
  ];
  return spreadSiblings(placed.sort((a, b) => a.at - b.at).map((p) => p.item));
}

/** Keeps the two directions of a word apart where there are enough other cards to put between them. */
function spreadSiblings(queue: readonly StudyItem[]): StudyItem[] {
  const waiting = [...queue];
  const out: StudyItem[] = [];
  const near = (from: number, to: number, item: StudyItem): boolean =>
    out.slice(Math.max(from, 0), to).some((i) => i.card.id === item.card.id);
  while (waiting.length > 0) {
    const next = waiting.findIndex((i) => !near(out.length - SIBLING_GAP, out.length, i));
    if (next >= 0) {
      out.push(...waiting.splice(next, 1));
      continue;
    }
    // Only siblings of the latest cards are left, so slot this one in earlier, as late as it fits.
    const item = waiting.shift()!;
    let at = out.length;
    while (at >= 0 && near(at - SIBLING_GAP, at + SIBLING_GAP, item)) at--;
    out.splice(at >= 0 ? at : out.length, 0, item);
  }
  return out;
}

/** More to practise once today's plan is done. */
export interface Extra {
  kind: 'new' | 'ahead';
  items: StudyItem[];
}

/**
 * What "Keep going" offers: new words beyond the daily limit, then new directions of words practised today, then
 * words closest to being due. Null once every item has been practised today.
 */
export function extraItems(items: readonly StudyItem[], states: States, now: Date, seed = 0): Extra | null {
  const unseen = items.filter((i) => isNew(states.get(keyOf(i))));
  const rested = unseen.filter((i) => !reviewedToday(states.get(siblingKey(i)), now));
  const fresh = shuffledByDay(onePerWord(rested.length > 0 ? rested : unseen), (i) => i.card.createdAt, seed);
  if (fresh.length > 0) return { kind: 'new', items: fresh.slice(0, EXTRA_SIZE) };

  const later = items.filter((i) => !reviewedToday(states.get(keyOf(i)), now));
  if (later.length === 0) return null;
  const soonest = shuffledByDay(later, (i) => states.get(keyOf(i))!.due!, seed).slice(0, EXTRA_SIZE);
  return { kind: 'ahead', items: spreadSiblings(soonest) };
}

/**
 * Puts a forgotten item back into the queue `gap` cards after position `from`, or at the end when
 * fewer remain. Any later copy of it is dropped so it comes back exactly once.
 */
export function withRetry(queue: readonly StudyItem[], from: number, item: StudyItem, gap = RETRY_GAP): StudyItem[] {
  const key = keyOf(item);
  const head = queue.slice(0, from);
  const rest = queue.slice(from).filter((i) => keyOf(i) !== key);
  return [...head, ...rest.slice(0, gap), item, ...rest.slice(gap)];
}
