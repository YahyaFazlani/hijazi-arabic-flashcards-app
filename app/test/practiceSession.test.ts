import { emptyState, itemKey, replay, type Card, type CardState, type Direction, type Grade, type PracticeMode, type Review } from '@kilma/core';
import { describe, expect, it } from 'vitest';
import { PracticeSession, type PracticeStore } from '../src/practice/practiceSession';

const card = (id: string, deckId = 'd1'): Card => ({
  id, deckId, arabic: id, translit: '', english: id, exampleAr: '', exampleEn: '', acceptedAnswers: [],
  memoryCue: '', imageFile: '', source: 'app',
  createdAt: new Date(2026, 0, 1, 12).toISOString(), updatedAt: new Date(2026, 0, 1, 12).toISOString(),
});
const deck = (n: number): Card[] => Array.from({ length: n }, (_, i) => card(`w${i}`));

/** The phone's store in memory, with real scheduling, plus a clock that moves on with every review. */
class FakePhone implements PracticeStore {
  clock = new Date(2026, 0, 10, 9);
  reviews: Review[] = [];
  mode: PracticeMode = 'ar_en';
  private seeds = 0;
  private ids = 0;

  constructor(public words: Card[]) {}

  newSession(): PracticeSession {
    return new PracticeSession(this, () => {}, () => ++this.seeds, () => this.clock);
  }

  cards = async (): Promise<Card[]> => this.words;
  practiceMode = async (): Promise<PracticeMode> => this.mode;
  setPracticeMode = async (mode: PracticeMode): Promise<void> => { this.mode = mode; };

  async states(): Promise<Map<string, CardState>> {
    const practised = new Map(this.reviews.map((r) => [itemKey(r.cardId, r.direction), r]));
    const states = await Promise.all([...practised.values()].map((r) => replay(r.cardId, this.reviews, r.direction)));
    return new Map(states.map((s) => [itemKey(s.cardId, s.direction), s]));
  }

  async recordReview(cardId: string, direction: Direction, grade: Grade, at: Date = this.clock) {
    const reviewId = `r${String(++this.ids).padStart(5, '0')}`;
    this.reviews.push({ id: reviewId, cardId, direction, grade, reviewedAt: at.toISOString(), source: 'app' });
    this.clock = new Date(this.clock.getTime() + 8000);
    return { reviewId, state: await replay(cardId, this.reviews, direction) };
  }

  async undoReview(reviewId: string): Promise<CardState | null> {
    const review = this.reviews.find((r) => r.id === reviewId);
    if (!review) return null;
    this.reviews = this.reviews.filter((r) => r !== review);
    const left = this.reviews.some((r) => r.cardId === review.cardId && r.direction === review.direction);
    return left ? replay(review.cardId, this.reviews, review.direction) : emptyState(review.cardId, review.direction);
  }
}

const shown = (s: PracticeSession): string | undefined => s.getSnapshot().item?.card.id;

/** Answers up to `limit` cards and returns the words shown, in order. `misses` are missed the first time only. */
async function play(s: PracticeSession, limit = 200, misses: ReadonlySet<string> = new Set()): Promise<string[]> {
  const seen: string[] = [];
  for (let id = shown(s); id !== undefined && seen.length < limit; id = shown(s)) {
    await s.grade(misses.has(id) && !seen.includes(id) ? 'forgot' : 'got_it');
    seen.push(id);
  }
  return seen;
}

describe('several sessions in one day', () => {
  it('never brings back a word recalled earlier that day, even one missed first', async () => {
    const phone = new FakePhone(deck(40));
    const misses = new Set(deck(40).filter((_, i) => i % 3 === 0).map((c) => c.id));
    const recalled = new Set<string>();
    for (const hour of [9, 13, 18, 21]) {
      phone.clock = new Date(2026, 0, 10, hour);
      const s = phone.newSession();
      await s.start(null);
      const before = phone.reviews.length;
      await play(s, 5, misses);
      const today = phone.reviews.slice(before);
      for (const r of today) expect(recalled.has(r.cardId)).toBe(false);
      for (const r of today) if (r.grade === 'got_it') recalled.add(r.cardId);
    }
    expect(recalled.size).toBeGreaterThan(5);
    expect(new Set(phone.reviews.map((r) => r.cardId)).size).toBeLessThanOrEqual(10);
  });

  it('starts in a different order each time', async () => {
    const phone = new FakePhone(deck(10));
    const orders = new Set<string>();
    for (let i = 0; i < 5; i++) {
      const s = phone.newSession();
      await s.start(null);
      const order = await play(s);
      orders.add(order.join());
      phone.reviews = [];
    }
    expect(orders.size).toBe(5);
  });

  it('brings a word back if the session was left right after missing it', async () => {
    const phone = new FakePhone(deck(10));
    const first = phone.newSession();
    await first.start(null);
    const missed = shown(first)!;
    await first.grade('forgot');
    const second = phone.newSession();
    await second.start(null);
    expect(await play(second)).toContain(missed);
  });
});

describe('one run', () => {
  it('repeats a missed word until it is recalled, spaced by other cards', async () => {
    const phone = new FakePhone(deck(10));
    const s = phone.newSession();
    await s.start(null);
    const hard = shown(s)!;
    const order: string[] = [];
    let misses = 0;
    for (let id = shown(s); id !== undefined; id = shown(s)) {
      order.push(id);
      await s.grade(id === hard && misses++ < 3 ? 'forgot' : 'got_it');
    }
    expect(order.filter((id) => id === hard)).toHaveLength(4);
    expect(order.indexOf(hard, 1)).toBe(6);
    expect(s.getSnapshot()).toMatchObject({ caughtUp: true, finished: 10, left: 0, missed: 1 });
  });

  it('counts progress by word, so a miss does not move it', async () => {
    const s = new FakePhone(deck(4)).newSession();
    await s.start(null);
    expect(s.getSnapshot()).toMatchObject({ finished: 0, left: 4 });
    await s.grade('forgot');
    expect(s.getSnapshot()).toMatchObject({ finished: 0, left: 4 });
    await s.grade('got_it');
    expect(s.getSnapshot()).toMatchObject({ finished: 1, left: 3 });
  });

  it('deals a one-word deck again after a miss, then finishes with nothing more to offer', async () => {
    const s = new FakePhone(deck(1)).newSession();
    await s.start(null);
    const { turn } = s.getSnapshot();
    await s.grade('forgot');
    expect(shown(s)).toBe('w0');
    expect(s.getSnapshot().turn).toBe(turn + 1);
    await s.grade('got_it');
    expect(s.getSnapshot()).toMatchObject({ item: null, caughtUp: true, more: null });
  });

  it('undoes a miss, and the last card of a finished run', async () => {
    const s = new FakePhone(deck(3)).newSession();
    await s.start(null);
    const first = shown(s);
    await s.grade('forgot');
    await s.undo();
    expect(shown(s)).toBe(first);
    expect(s.getSnapshot()).toMatchObject({ left: 3, missed: 0, canUndo: false });

    const order = await play(s);
    expect(order).toHaveLength(3);
    await s.undo();
    expect(shown(s)).toBe(order[2]);
    expect(s.getSnapshot()).toMatchObject({ caughtUp: false, finished: 2, left: 1 });
  });

  it('keeps the card, the order and the chosen new words when words sync in', async () => {
    const phone = new FakePhone(deck(30));
    const s = phone.newSession();
    await s.start(null);
    await s.grade('got_it');
    const onScreen = shown(s);
    const { turn } = s.getSnapshot();

    const control = new FakePhone(deck(30)).newSession();
    await control.start(null);
    const expected = (await play(control)).slice(1);

    // Added later than the rest, so today's new words are already taken.
    phone.words = [...phone.words, { ...card('late'), createdAt: new Date(2026, 0, 9, 12).toISOString() }];
    await s.refresh();
    expect(shown(s)).toBe(onScreen);
    expect(s.getSnapshot()).toMatchObject({ turn, finished: 1, left: 9 });
    expect(await play(s)).toEqual(expected);
  });
});

describe('keep going', () => {
  it('adds ten new words at a time, then words that are not due, then stops', async () => {
    const phone = new FakePhone(deck(15));
    const s = phone.newSession();
    await s.start(null);
    expect(await play(s)).toHaveLength(10);
    expect(s.getSnapshot().more).toEqual({ kind: 'new', count: 5 });
    s.keepGoing();
    expect(await play(s)).toHaveLength(5);
    expect(s.getSnapshot()).toMatchObject({ caughtUp: true, more: null });

    phone.clock = new Date(2026, 0, 11, 9);
    const nextDay = phone.newSession();
    await nextDay.start(null);
    expect(nextDay.getSnapshot()).toMatchObject({ caughtUp: true, more: { kind: 'ahead', count: 10 } });
    nextDay.keepGoing();
    expect(await play(nextDay)).toHaveLength(10);
    expect(nextDay.getSnapshot().more).toEqual({ kind: 'ahead', count: 5 });
  });

  it('still offers a small deck in the other direction on the same day', async () => {
    const phone = new FakePhone(deck(3));
    const s = phone.newSession();
    await s.start(null);
    await play(s);
    await s.setMode('en_ar');
    expect(s.getSnapshot()).toMatchObject({ caughtUp: true, more: { kind: 'new', count: 3 } });
    s.keepGoing();
    expect(await play(s)).toHaveLength(3);
  });
});
