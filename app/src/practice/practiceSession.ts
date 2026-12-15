import {
  isDue, itemKey, sessionQueue, studyItems, withRetry,
  type Card, type CardState, type Grade, type PracticeMode, type StudyItem,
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
  /** Everything due and new has been shown this run; words remain but none need practice now. */
  caughtUp: boolean;
  /** Showing not-yet-due words after being caught up. Caught up while ahead means every word was shown. */
  ahead: boolean;
  /** Grades given in this run. */
  gotIt: number;
  forgot: number;
  /** Items still due in this run. */
  dueLeft: number;
  canUndo: boolean;
}

interface Graded {
  reviewId: string;
  item: StudyItem;
  grade: Grade;
  /** This grade put the item back in the queue for a second try. */
  queuedRetry: boolean;
}

const EMPTY: PracticeSnapshot = {
  deckId: null, mode: 'ar_en', item: null, turn: 0, ready: false, caughtUp: false, ahead: false, gotIt: 0, forgot: 0, dueLeft: 0, canUndo: false,
};

const keyOf = (i: StudyItem): string => itemKey(i.card.id, i.direction);
const sameItem = (a: StudyItem | null, b: StudyItem | null): boolean => a !== null && b !== null && keyOf(a) === keyOf(b);

/**
 * One practice run over the FSRS-ordered queue. Each direction of a word is its own card with its
 * own schedule. Within a run, a word you got is not shown again, and a word you forgot comes back
 * once a few cards later. When nothing due or new is left the run is caught up; practising ahead
 * then offers not-yet-due words, each at most once. Grading is saved locally before the next card
 * shows, and the run keeps its grades so they can be undone in reverse order.
 */
export class PracticeSession {
  private queue: StudyItem[] = [];
  private index = 0;
  private pool: StudyItem[] = [];
  private states = new Map<string, CardState>();
  private history: Graded[] = [];
  /** Items this run won't show again. */
  private done = new Set<string>();
  /** Items forgotten once this run and already given their second try in the queue. */
  private retried = new Set<string>();
  /** Practising words that aren't due yet, after being caught up. */
  private ahead = false;
  private snapshot: PracticeSnapshot = EMPTY;
  private readonly listeners = new Set<() => void>();

  constructor(private readonly store: LocalStore, private readonly onChanged: () => void) {}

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
    this.done = new Set();
    this.retried = new Set();
    this.ahead = false;
    this.set({ ...EMPTY, mode: this.snapshot.mode, deckId });
    await this.load();
    this.rebuild(null);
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
    const key = keyOf(item);
    const { reviewId, state } = await this.store.recordReview(item.card.id, item.direction, grade);
    this.states.set(key, state);
    // A first "Forgot" earns one more try later in this run; anything else finishes the item.
    const queuedRetry = grade === 'forgot' && !this.retried.has(key);
    if (queuedRetry) {
      this.retried.add(key);
      this.queue = withRetry(this.queue, this.index + 1, item);
    } else {
      this.done.add(key);
    }
    this.history.push({ reviewId, item, grade, queuedRetry });
    this.onChanged();
    this.index += 1;
    if (this.index >= this.queue.length) this.rebuild(item);
    else this.show(this.queue[this.index] ?? null);
  }

  /** After being caught up: keep going with words that aren't due yet, each once. */
  practiceAhead(): void {
    this.ahead = true;
    this.rebuild(null);
  }

  /** Takes back the last grade and shows that card again. */
  async undo(): Promise<void> {
    const last = this.history.pop();
    if (!last) return;
    const key = keyOf(last.item);
    const state = await this.store.undoReview(last.reviewId);
    if (state) this.states.set(key, state);
    this.done.delete(key);
    if (last.queuedRetry) this.retried.delete(key);
    this.onChanged();
    // Dropping later copies also takes back the second try a "Forgot" queued.
    this.queue = [last.item, ...this.queue.slice(this.index).filter((i) => !sameItem(i, last.item))];
    this.index = 0;
    this.show(last.item);
  }

  /** Words may have synced in, changed or been deleted; pick that up without interrupting the card on screen. */
  async refresh(): Promise<void> {
    await this.load();
    const known = new Set(this.pool.map(keyOf));
    const onScreen = this.snapshot.item;
    const current = onScreen && known.has(keyOf(onScreen)) ? this.pool.find((i) => sameItem(i, onScreen)) ?? null : null;
    this.history = this.history.filter((h) => known.has(keyOf(h.item)));
    // Second tries already waiting keep their place in line.
    const retries = this.queue.slice(this.index + 1)
      .filter((i) => known.has(keyOf(i)) && this.retried.has(keyOf(i)) && !this.done.has(keyOf(i)));
    const waiting = new Set(retries.map(keyOf));
    let rest = this.remaining().filter((i) => !sameItem(i, current) && !waiting.has(keyOf(i)));
    for (const retry of retries) rest = withRetry(rest, 0, retry);
    this.queue = current ? [current, ...rest] : rest;
    this.index = 0;
    this.show(this.queue[0] ?? null, current === null);
  }

  private async load(): Promise<void> {
    const cards = await this.store.cards();
    const deckId = this.snapshot.deckId;
    const inDeck: Card[] = deckId ? cards.filter((c) => c.deckId === deckId) : cards;
    this.pool = studyItems(inDeck, this.snapshot.mode);
    this.states = await this.store.states();
  }

  private remaining(): StudyItem[] {
    return sessionQueue(this.pool, this.states, new Date(), this.done, this.ahead);
  }

  private rebuild(justReviewed: StudyItem | null): void {
    const queue = this.remaining();
    // Don't show the same word twice in a row (either way round) when there is anything else to show.
    const repeats = (i: StudyItem | undefined): boolean => i !== undefined && i.card.id === justReviewed?.card.id;
    const fresh = queue.findIndex((i) => !repeats(i));
    if (fresh > 0) queue.push(...queue.splice(0, fresh));
    this.queue = queue;
    this.index = 0;
    this.show(queue[0] ?? null);
  }

  /** Puts an item on screen. `dealt` is false only when a refresh keeps the same card in place. */
  private show(item: StudyItem | null, dealt = true): void {
    const now = new Date();
    this.set({
      ...this.snapshot,
      item,
      turn: dealt ? this.snapshot.turn + 1 : this.snapshot.turn,
      ready: true,
      caughtUp: item === null && this.pool.length > 0,
      ahead: this.ahead,
      gotIt: this.history.filter((h) => h.grade === 'got_it').length,
      forgot: this.history.filter((h) => h.grade === 'forgot').length,
      dueLeft: this.pool.filter((i) => !this.done.has(keyOf(i)) && isDue(this.states.get(keyOf(i)), now)).length,
      canUndo: this.history.length > 0,
    });
  }

  private set(next: PracticeSnapshot): void {
    this.snapshot = next;
    for (const l of this.listeners) l();
  }
}
