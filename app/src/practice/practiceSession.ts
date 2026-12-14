import {
  buildQueue, isDue, itemKey, studyItems,
  type Card, type CardState, type Grade, type PracticeMode, type StudyItem,
} from '@kilma/core';
import type { LocalStore } from '../data/localStore';

export interface PracticeSnapshot {
  deckId: string | null;
  /** Which way practice asks: Arabic → English, English → Arabic, or both mixed. */
  mode: PracticeMode;
  /** The word on screen and which way it's being asked. */
  item: StudyItem | null;
  /** False until the first queue is loaded, so screens can tell "loading" from "no cards yet". */
  ready: boolean;
  /** Grades given in this run. */
  gotIt: number;
  forgot: number;
  /** Cards in this run's pool that are new or due right now. */
  dueLeft: number;
  canUndo: boolean;
}

interface Graded { reviewId: string; item: StudyItem; grade: Grade }

const EMPTY: PracticeSnapshot = {
  deckId: null, mode: 'ar_en', item: null, ready: false, gotIt: 0, forgot: 0, dueLeft: 0, canUndo: false,
};

const keyOf = (i: StudyItem): string => itemKey(i.card.id, i.direction);
const sameItem = (a: StudyItem | null, b: StudyItem | null): boolean => a !== null && b !== null && keyOf(a) === keyOf(b);

/**
 * One endless practice run. Holds the FSRS-ordered queue in memory; when it runs out, it rebuilds
 * from the latest states so practice never ends. Each direction of a word is its own card with its
 * own schedule. Grading is saved locally before the next card shows, and the run keeps its grades
 * so they can be undone in reverse order.
 */
export class PracticeSession {
  private queue: StudyItem[] = [];
  private index = 0;
  private pool: StudyItem[] = [];
  private states = new Map<string, CardState>();
  private history: Graded[] = [];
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
    const { reviewId, state } = await this.store.recordReview(item.card.id, item.direction, grade);
    this.states.set(keyOf(item), state);
    this.history.push({ reviewId, item, grade });
    this.onChanged();
    this.index += 1;
    if (this.index >= this.queue.length) this.rebuild(item);
    else this.show(this.queue[this.index] ?? null);
  }

  /** Takes back the last grade and shows that card again. */
  async undo(): Promise<void> {
    const last = this.history.pop();
    if (!last) return;
    const state = await this.store.undoReview(last.reviewId);
    if (state) this.states.set(keyOf(last.item), state);
    this.onChanged();
    this.queue = [last.item, ...this.queue.slice(this.index).filter((i) => !sameItem(i, last.item))];
    this.index = 0;
    this.show(last.item);
  }

  /** Words may have synced in, changed or been deleted; pick that up without interrupting the card on screen. */
  async refresh(): Promise<void> {
    await this.load();
    const onScreen = this.snapshot.item;
    const current = onScreen ? this.pool.find((i) => sameItem(i, onScreen)) ?? null : null;
    const known = new Set(this.pool.map(keyOf));
    this.history = this.history.filter((h) => known.has(keyOf(h.item)));
    const rest = buildQueue(this.pool, this.states, new Date()).filter((i) => !sameItem(i, current));
    this.queue = current ? [current, ...rest] : rest;
    this.index = 0;
    this.show(this.queue[0] ?? null);
  }

  private async load(): Promise<void> {
    const cards = await this.store.cards();
    const deckId = this.snapshot.deckId;
    const inDeck: Card[] = deckId ? cards.filter((c) => c.deckId === deckId) : cards;
    this.pool = studyItems(inDeck, this.snapshot.mode);
    this.states = await this.store.states();
  }

  private rebuild(justReviewed: StudyItem | null): void {
    const queue = buildQueue(this.pool, this.states, new Date());
    // Don't show the same word twice in a row (either way round) when there is anything else to show.
    const repeats = (i: StudyItem | undefined): boolean => i !== undefined && i.card.id === justReviewed?.card.id;
    const fresh = queue.findIndex((i) => !repeats(i));
    if (fresh > 0) queue.push(...queue.splice(0, fresh));
    this.queue = queue;
    this.index = 0;
    this.show(queue[0] ?? null);
  }

  private show(item: StudyItem | null): void {
    const now = new Date();
    this.set({
      ...this.snapshot,
      item,
      ready: true,
      gotIt: this.history.filter((h) => h.grade === 'got_it').length,
      forgot: this.history.filter((h) => h.grade === 'forgot').length,
      dueLeft: this.pool.filter((i) => isDue(this.states.get(keyOf(i)), now)).length,
      canUndo: this.history.length > 0,
    });
  }

  private set(next: PracticeSnapshot): void {
    this.snapshot = next;
    for (const l of this.listeners) l();
  }
}
