import {
  extraItems, itemKey, planToday, studyItems, todayQueue, withRetry,
  type Card, type CardState, type Extra, type Grade, type PracticeMode, type StudyItem,
} from '@kilma/core';
import type { LocalStore } from '../data/localStore';

export interface PracticeSnapshot {
  deckId: string | null;
  /** Which way practice asks: Arabic → English, English → Arabic, or both mixed. */
  mode: PracticeMode;
  /** The word on screen and which way it's being asked. */
  item: StudyItem | null;
  /** Counts cards dealt this run, so the same word shown again is a fresh card (face down, no answer). */
  turn: number;
  /** False until the first queue is loaded, so screens can tell "loading" from "no cards yet". */
  ready: boolean;
  /** Everything planned for this run has been recalled; words exist but none need practice now. */
  caughtUp: boolean;
  /** Words recalled in this run. */
  finished: number;
  /** Words still to recall in this run, including missed ones waiting to come back. */
  left: number;
  /** Words missed at least once in this run. */
  missed: number;
  /** What "Keep going" would add once caught up; null when every word has been practised today. */
  more: { kind: Extra['kind']; count: number } | null;
  canUndo: boolean;
}

interface Graded {
  reviewId: string;
  item: StudyItem;
  grade: Grade;
}

/** The parts of the phone's store a run needs. */
export type PracticeStore = Pick<LocalStore, 'cards' | 'states' | 'recordReview' | 'undoReview' | 'practiceMode' | 'setPracticeMode'>;

const EMPTY: PracticeSnapshot = {
  deckId: null, mode: 'ar_en', item: null, turn: 0, ready: false, caughtUp: false, finished: 0, left: 0, missed: 0, more: null, canUndo: false,
};

const randomSeed = (): number => Math.floor(Math.random() * 2 ** 32);
const keyOf = (i: StudyItem): string => itemKey(i.card.id, i.direction);
const sameItem = (a: StudyItem | null, b: StudyItem | null): boolean => a !== null && b !== null && keyOf(a) === keyOf(b);

/**
 * One practice run over today's plan, in an order that differs every run. Each direction of a word is its own
 * card with its own schedule. A word you got is finished; a word you forgot keeps coming back a few cards later
 * until you get it. When nothing is left the run is caught up, and keepGoing() adds a few more words at a time.
 * Grading is saved locally before the next card shows, and the run keeps its grades so they can be undone in
 * reverse order.
 */
export class PracticeSession {
  private queue: StudyItem[] = [];
  private index = 0;
  private pool: StudyItem[] = [];
  private states = new Map<string, CardState>();
  private history: Graded[] = [];
  /** Words added by "Keep going", beyond today's plan. */
  private extra: StudyItem[] = [];
  /** Fixes this run's shuffle, so re-planning mid-run keeps the same order and new words. */
  private seed = 0;
  private snapshot: PracticeSnapshot = EMPTY;
  private readonly listeners = new Set<() => void>();

  constructor(
    private readonly store: PracticeStore,
    private readonly onChanged: () => void,
    private readonly newSeed: () => number = randomSeed,
    private readonly now: () => Date = () => new Date(),
  ) {}

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getSnapshot = (): PracticeSnapshot => this.snapshot;

  /** Picks up the direction chosen last time on this phone. */
  async loadMode(): Promise<void> {
    this.set({ ...this.snapshot, mode: await this.store.practiceMode() });
  }

  async start(deckId: string | null): Promise<void> {
    this.history = [];
    this.extra = [];
    this.seed = this.newSeed();
    this.set({ ...EMPTY, mode: this.snapshot.mode, deckId });
    await this.load();
    this.deal(this.remaining());
  }

  /** Switches direction, remembers it, and starts the run over in the new direction. */
  async setMode(mode: PracticeMode): Promise<void> {
    if (mode === this.snapshot.mode) return;
    await this.store.setPracticeMode(mode);
    this.set({ ...this.snapshot, mode });
    if (this.snapshot.ready) await this.start(this.snapshot.deckId);
  }

  async grade(grade: Grade): Promise<void> {
    const item = this.snapshot.item;
    if (!item) return;
    const { reviewId, state } = await this.store.recordReview(item.card.id, item.direction, grade, this.now());
    this.states.set(keyOf(item), state);
    this.history.push({ reviewId, item, grade });
    if (grade === 'forgot') this.queue = withRetry(this.queue, this.index + 1, item);
    this.onChanged();
    this.index += 1;
    // At the end, plan once more: words may have become due while practising.
    if (this.index >= this.queue.length) this.deal(this.remaining());
    else this.show(this.queue[this.index] ?? null);
  }

  /** After being caught up: adds a few new words, or words that aren't due yet. */
  keepGoing(): void {
    this.extra = extraItems(this.pool, this.states, this.now(), this.seed)?.items ?? [];
    this.deal(this.remaining());
  }

  /** Takes back the last grade and shows that card again. */
  async undo(): Promise<void> {
    const last = this.history.pop();
    if (!last) return;
    const state = await this.store.undoReview(last.reviewId);
    if (state) this.states.set(keyOf(last.item), state);
    this.onChanged();
    // Dropping later copies also takes back the retry a "Forgot" queued.
    this.deal([last.item, ...this.queue.slice(this.index).filter((i) => !sameItem(i, last.item))]);
  }

  /** Words may have synced in, changed or been deleted; pick that up without interrupting the card on screen. */
  async refresh(): Promise<void> {
    await this.load();
    const fresh = new Map(this.pool.map((i) => [keyOf(i), i]));
    const onScreen = this.snapshot.item;
    const current = onScreen ? fresh.get(keyOf(onScreen)) ?? null : null;
    this.history = this.history.filter((h) => fresh.has(keyOf(h.item)));
    // Missed words already waiting keep their place in line.
    const missed = this.missedKeys();
    const finished = this.finishedKeys();
    const retries = this.queue.slice(this.index + 1)
      .map(keyOf).filter((key) => missed.has(key) && !finished.has(key))
      .flatMap((key) => fresh.get(key) ?? []);
    const waiting = new Set(retries.map(keyOf));
    let rest = this.remaining().filter((i) => !sameItem(i, current) && !waiting.has(keyOf(i)));
    for (const retry of retries) rest = withRetry(rest, 0, retry);
    this.deal(current ? [current, ...rest] : rest, current === null);
  }

  private async load(): Promise<void> {
    const cards = await this.store.cards();
    const deckId = this.snapshot.deckId;
    const inDeck: Card[] = deckId ? cards.filter((c) => c.deckId === deckId) : cards;
    this.pool = studyItems(inDeck, this.snapshot.mode);
    this.states = await this.store.states();
  }

  /** Today's plan plus anything "Keep going" added, without the words this run has finished. */
  private remaining(): StudyItem[] {
    const inPool = new Map(this.pool.map((i) => [keyOf(i), i]));
    const planned = todayQueue(planToday(this.pool, this.states, this.now(), this.seed));
    const extra = this.extra.flatMap((i) => inPool.get(keyOf(i)) ?? []);
    const finished = this.finishedKeys();
    const byKey = new Map([...planned, ...extra].map((i) => [keyOf(i), i]));
    return [...byKey.values()].filter((i) => !finished.has(keyOf(i)));
  }

  private missedKeys(): Set<string> {
    return new Set(this.history.filter((h) => h.grade === 'forgot').map((h) => keyOf(h.item)));
  }

  private finishedKeys(): Set<string> {
    return new Set(this.history.filter((h) => h.grade === 'got_it').map((h) => keyOf(h.item)));
  }

  /** Replaces the queue and shows its first item. `dealt` is false only when a refresh keeps the same card in place. */
  private deal(queue: StudyItem[], dealt = true): void {
    this.queue = queue;
    this.index = 0;
    this.show(queue[0] ?? null, dealt);
  }

  private show(item: StudyItem | null, dealt = true): void {
    const more = item === null ? extraItems(this.pool, this.states, this.now(), this.seed) : null;
    this.set({
      ...this.snapshot,
      item,
      turn: dealt ? this.snapshot.turn + 1 : this.snapshot.turn,
      ready: true,
      caughtUp: item === null && this.pool.length > 0,
      finished: this.finishedKeys().size,
      left: new Set(this.queue.slice(this.index).map(keyOf)).size,
      missed: this.missedKeys().size,
      more: more && { kind: more.kind, count: more.items.length },
      canUndo: this.history.length > 0,
    });
  }

  private set(next: PracticeSnapshot): void {
    this.snapshot = next;
    for (const l of this.listeners) l();
  }
}
