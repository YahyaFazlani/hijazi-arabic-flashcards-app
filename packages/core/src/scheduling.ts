import { DefaultScheduler, Rating, type Grade as FsrsGrade } from 'ts-fsrs';
import type { CardState, Direction, Grade, Review } from './types.ts';

const createScheduler = () => DefaultScheduler({ version: 'FSRS-7', enableFuzz: false, desiredRetention: 0.9 });
type Scheduler = Awaited<ReturnType<typeof createScheduler>>;
type FsrsCard = ReturnType<Scheduler['review']>['card'];

let schedulerPromise: Promise<Scheduler> | null = null;

/** One scheduler per process. Fuzz is off so app and MCP compute identical states. */
export function getScheduler(): Promise<Scheduler> {
  schedulerPromise ??= createScheduler();
  return schedulerPromise;
}

const GRADE_TO_RATING: Record<Grade, FsrsGrade> = {
  forgot: Rating.Again,
  got_it: Rating.Good,
};

const DAY_MS = 86_400_000;

/**
 * When to show a card next. FSRS works in fractions of a day, so a word missed and then recalled could come
 * back within the hour. Here a recalled word rests for at least a day, and a missed one is due until recalled.
 */
function nextDue(fsrsDue: Date, last: Review): string {
  const reviewedAt = new Date(last.reviewedAt).getTime();
  if (last.grade === 'forgot') return new Date(reviewedAt).toISOString();
  return new Date(Math.max(fsrsDue.getTime(), reviewedAt + DAY_MS)).toISOString();
}

export function emptyState(cardId: string, direction: Direction = 'ar_en'): CardState {
  return { cardId, direction, due: null, stability: 0, stabilityFast: 0, difficulty: 0, reps: 0, lapses: 0, firstReview: null, lastReview: null };
}

/** Key for per-direction maps: each direction of a word is scheduled on its own. */
export const itemKey = (cardId: string, direction: Direction): string => `${cardId}:${direction}`;

/**
 * Folds a card's full review log (in any order) for one direction into its FSRS state.
 * Reviews are the source of truth, so merging logs from the app and ChatGPT
 * and replaying gives the same answer on both sides.
 */
export async function replay(cardId: string, reviews: readonly Review[], direction: Direction = 'ar_en'): Promise<CardState> {
  const own = reviews
    .filter((r) => r.cardId === cardId && r.direction === direction)
    .sort((a, b) => a.reviewedAt.localeCompare(b.reviewedAt) || a.id.localeCompare(b.id));
  const first = own[0];
  if (!first) return emptyState(cardId, direction);

  const scheduler = await getScheduler();
  let card: FsrsCard = scheduler.newCard({ now: new Date(first.reviewedAt) });
  for (const review of own) {
    card = scheduler.review({ card, grade: GRADE_TO_RATING[review.grade], now: new Date(review.reviewedAt) }).card;
  }
  return {
    cardId,
    direction,
    due: nextDue(card.dueAt, own[own.length - 1]!),
    stability: card.stability,
    stabilityFast: card.stabilityFast,
    difficulty: card.difficulty,
    reps: card.reps,
    lapses: card.lapses,
    firstReview: new Date(first.reviewedAt).toISOString(),
    lastReview: card.lastReviewAt ? card.lastReviewAt.toISOString() : null,
  };
}

/** Replays each card in one direction. The map is keyed by card id. */
export async function replayAll(
  cardIds: readonly string[],
  reviews: readonly Review[],
  direction: Direction = 'ar_en',
): Promise<Map<string, CardState>> {
  const byCard = new Map<string, Review[]>();
  for (const r of reviews) {
    const list = byCard.get(r.cardId) ?? [];
    list.push(r);
    byCard.set(r.cardId, list);
  }
  const out = new Map<string, CardState>();
  for (const id of cardIds) out.set(id, await replay(id, byCard.get(id) ?? [], direction));
  return out;
}
