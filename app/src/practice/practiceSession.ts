import { buildQueue, type Card, type Grade } from '@kilma/core';
import type { LocalStore } from '../data/localStore';

export interface PracticeSnapshot {
  deckId: string | null;
  card: Card | null;
  /** False until the first queue is loaded, so screens can tell "loading" from "no cards yet". */
  ready: boolean;
}

/**
 * One endless practice run. Holds the FSRS-ordered queue in memory; when it runs out, it rebuilds
 * from the latest states so practice never ends. Grading is saved locally before the next card shows.
 */
export class PracticeSession {
  private queue: Card[] = [];
  private index = 0;
  private snapshot: PracticeSnapshot = { deckId: null, card: null, ready: false };
  private readonly listeners = new Set<() => void>();

  constructor(private readonly store: LocalStore, private readonly onGraded: () => void) {}

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getSnapshot = (): PracticeSnapshot => this.snapshot;

  async start(deckId: string | null): Promise<void> {
    this.set({ deckId, card: null, ready: false });
    await this.rebuild(null);
  }

  async grade(grade: Grade): Promise<void> {
    const card = this.snapshot.card;
    if (!card) return;
    await this.store.recordReview(card.id, grade);
    this.onGraded();
    this.index += 1;
    if (this.index >= this.queue.length) await this.rebuild(card.id);
    else this.set({ ...this.snapshot, card: this.queue[this.index] ?? null });
  }

  /** New cards may have synced in; pick them up without interrupting the card on screen. */
  async refresh(): Promise<void> {
    const current = this.snapshot.card;
    const cards = await this.store.cards();
    const states = await this.store.states();
    const rest = buildQueue(cards, states, new Date(), this.snapshot.deckId ?? undefined).filter((c) => c.id !== current?.id);
    this.queue = current ? [current, ...rest] : rest;
    this.index = 0;
    this.set({ ...this.snapshot, card: this.queue[0] ?? null, ready: true });
  }

  private async rebuild(justReviewedId: string | null): Promise<void> {
    const cards = await this.store.cards();
    const states = await this.store.states();
    const queue = buildQueue(cards, states, new Date(), this.snapshot.deckId ?? undefined);
    // Don't show the same card twice in a row when there is anything else to show.
    if (queue.length > 1 && queue[0]?.id === justReviewedId) queue.push(queue.shift()!);
    this.queue = queue;
    this.index = 0;
    this.set({ ...this.snapshot, card: queue[0] ?? null, ready: true });
  }

  private set(next: PracticeSnapshot): void {
    this.snapshot = next;
    for (const l of this.listeners) l();
  }
}
