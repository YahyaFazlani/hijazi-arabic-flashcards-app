import { DefaultScheduler, Rating, type Grade as FsrsGrade } from 'ts-fsrs';
import type { CardState, Grade, Review } from './types.ts';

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

export function emptyState(cardId: string): CardState {
  return { cardId, due: null, stability: 0, stabilityFast: 0, difficulty: 0, reps: 0, lapses: 0, lastReview: null };
}

/**
 * Folds a card's full review log (in any order) into its FSRS state.
 * Reviews are the source of truth, so merging logs from the app and ChatGPT
 * and replaying gives the same answer on both sides.
 */
export async function replay(cardId: string, reviews: readonly Review[]): Promise<CardState> {
  const own = reviews
    .filter((r) => r.cardId === cardId)
    .sort((a, b) => a.reviewedAt.localeCompare(b.reviewedAt) || a.id.localeCompare(b.id));
  const first = own[0];
  if (!first) return emptyState(cardId);

  const scheduler = await getScheduler();
  let card: FsrsCard = scheduler.newCard({ now: new Date(first.reviewedAt) });
  for (const review of own) {
    card = scheduler.review({ card, grade: GRADE_TO_RATING[review.grade], now: new Date(review.reviewedAt) }).card;
  }
  return {
    cardId,
    due: card.dueAt.toISOString(),
    stability: card.stability,
    stabilityFast: card.stabilityFast,
    difficulty: card.difficulty,
    reps: card.reps,
    lapses: card.lapses,
    lastReview: card.lastReviewAt ? card.lastReviewAt.toISOString() : null,
  };
}

/** Replays every card touched by `reviews`. */
export async function replayAll(cardIds: readonly string[], reviews: readonly Review[]): Promise<Map<string, CardState>> {
  const byCard = new Map<string, Review[]>();
  for (const r of reviews) {
    const list = byCard.get(r.cardId) ?? [];
    list.push(r);
    byCard.set(r.cardId, list);
  }
  const out = new Map<string, CardState>();
  for (const id of cardIds) out.set(id, await replay(id, byCard.get(id) ?? []));
  return out;
}
