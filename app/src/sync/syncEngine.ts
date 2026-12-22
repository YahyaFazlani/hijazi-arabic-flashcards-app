import type { Card, Deck, Review } from '@kilma/core';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { DeletableTable, LocalStore, Tombstone } from '../data/localStore';

const PAGE = 1000;
/** Re-read a little before the last cursor so rows committed slightly out of order are not missed. Upserts are idempotent. */
const OVERLAP_MS = 60_000;
const UNIQUE_VIOLATION = '23505';

type Row = Record<string, unknown>;
/** Rows changed since the last sync, and where the next one should start once they're stored. */
interface Changes { rows: Row[]; metaKey: string; cursor: string | null }

const rowToDeck = (r: Row): Deck => ({
  id: r.id as string, name: r.name as string, createdAt: r.created_at as string, updatedAt: r.updated_at as string,
});
const rowToCard = (r: Row): Card & { arabicKey: string } => ({
  id: r.id as string, deckId: r.deck_id as string, arabic: r.arabic as string, arabicKey: r.arabic_key as string,
  translit: r.translit as string, english: r.english as string, exampleAr: r.example_ar as string,
  exampleEn: r.example_en as string, acceptedAnswers: r.accepted_answers as string[],
  memoryCue: r.memory_cue as string, imageFile: r.image_file as string, source: r.source as Card['source'],
  createdAt: r.created_at as string, updatedAt: r.updated_at as string,
});
const rowToReview = (r: Row): Review => ({
  id: r.id as string, cardId: r.card_id as string, direction: (r.direction ?? 'ar_en') as Review['direction'],
  grade: r.grade as Review['grade'],
  reviewedAt: r.reviewed_at as string, source: r.source as Review['source'],
});

const rowToTombstone = (r: Row): Tombstone => ({ tableName: r.table_name as DeletableTable, rowId: r.row_id as string });

/**
 * Two-way sync between the phone copy and Supabase.
 * 1. Pull deletions first, so nothing dirty here still points at a row that's gone on the server
 *    (pushing it would fail on a foreign key every time).
 * 2. Push this phone's deletes, then decks, cards and reviews (in that order, so foreign keys exist).
 * 3. Pull everything changed since the last cursor.
 * FSRS state is recomputed from the merged review log, so the app and ChatGPT never overwrite each other.
 */
export class SyncEngine {
  private running: Promise<boolean> | null = null;

  constructor(private readonly store: LocalStore, private readonly db: SupabaseClient) {}

  /** Runs one sync; concurrent callers share the run. Resolves true if anything was pulled. */
  sync(): Promise<boolean> {
    this.running ??= this.run().finally(() => { this.running = null; });
    return this.running;
  }

  private async run(): Promise<boolean> {
    const { data } = await this.db.auth.getSession();
    if (!data.session) return false;
    const deleted = await this.pullDeletions();
    await this.pushDeletes();
    await this.pushDecks();
    await this.pushCards(data.session.user.id);
    await this.pushReviews();
    return (await this.pull()) || deleted;
  }

  private async pullDeletions(): Promise<boolean> {
    const deletions = await this.fetchSince('deletions', 'deleted_at', 'row_id');
    const tombstones = deletions.rows.map(rowToTombstone);
    await this.store.applyRemoteDeletions(tombstones);
    await this.saveCursor(deletions);
    return tombstones.length > 0;
  }

  private async pushDeletes(): Promise<void> {
    const pending = await this.store.pendingDeletes();
    for (const table of ['reviews', 'cards', 'decks'] as const) {
      const items = pending.filter((t) => t.tableName === table);
      if (items.length === 0) continue;
      // Deleting a row that is already gone is a no-op, so retries are safe.
      const { error } = await this.db.from(table).delete().in('id', items.map((t) => t.rowId));
      if (error) throw error;
      await this.store.clearPendingDeletes(items);
    }
  }

  /** By id, so a rename updates the deck. A name clash means the deck was made elsewhere first: adopt that one. */
  private async pushDecks(): Promise<void> {
    for (const deck of await this.store.dirtyDecks()) {
      const { error } = await this.db.from('decks').upsert({ id: deck.id, name: deck.name }, { onConflict: 'id' });
      if (error?.code === UNIQUE_VIOLATION) {
        const { data, error: findError } = await this.db.from('decks').select('id').eq('name', deck.name).single();
        if (findError) throw findError;
        await this.store.remapDeck(deck.id, data.id as string);
        continue;
      }
      if (error) throw error;
      await this.store.markClean('decks', [deck.id]);
    }
  }

  private async pushCards(userId: string): Promise<void> {
    for (const card of await this.store.dirtyCards()) {
      const { error } = await this.db.from('cards').upsert({
        id: card.id, deck_id: card.deckId, arabic: card.arabic, arabic_key: card.arabicKey, translit: card.translit,
        english: card.english, example_ar: card.exampleAr, example_en: card.exampleEn,
        accepted_answers: card.acceptedAnswers, source: card.source, created_at: card.createdAt,
        // Left out when unchanged here: the server may have newer ones this phone hasn't pulled yet.
        ...(card.cueChanged && { memory_cue: card.memoryCue }),
        ...(card.imageChanged && { image_file: card.imageFile }),
      }, { onConflict: 'id' });
      if (error?.code === UNIQUE_VIOLATION) {
        // Same word was added elsewhere (e.g. from ChatGPT) before this phone synced.
        const { data, error: findError } = await this.db.from('cards').select('id')
          .eq('user_id', userId).eq('arabic_key', card.arabicKey).single();
        if (findError) throw findError;
        await this.store.remapCard(card.id, data.id as string);
        continue;
      }
      if (error) throw error;
      await this.store.markClean('cards', [card.id]);
    }
  }

  private async pushReviews(): Promise<void> {
    for (let batch = await this.store.dirtyReviews(); batch.length > 0; batch = await this.store.dirtyReviews()) {
      const { error } = await this.db.from('reviews').upsert(
        batch.map((r) => ({
          id: r.id, card_id: r.cardId, direction: r.direction, grade: r.grade, reviewed_at: r.reviewedAt, source: r.source,
        })),
        { onConflict: 'id', ignoreDuplicates: true },
      );
      if (error) throw error;
      await this.store.markClean('reviews', batch.map((r) => r.id));
    }
  }

  private async pull(): Promise<boolean> {
    const fetched = [
      await this.fetchSince('decks', 'updated_at'),
      await this.fetchSince('cards', 'updated_at'),
      await this.fetchSince('reviews', 'synced_at'),
    ] as const;
    const decks = fetched[0].rows.map(rowToDeck);
    const cards = fetched[1].rows.map(rowToCard);
    const reviews = fetched[2].rows.map(rowToReview);
    if (decks.length + cards.length + reviews.length === 0) return false;

    await this.store.upsertRemote(decks, cards, reviews);
    await this.store.recomputeStates([...cards.map((c) => c.id), ...reviews.map((r) => r.cardId)]);
    for (const changes of fetched) await this.saveCursor(changes);
    return true;
  }

  private async fetchSince(
    table: 'decks' | 'cards' | 'reviews' | 'deletions',
    column: 'updated_at' | 'synced_at' | 'deleted_at',
    tiebreak: 'id' | 'row_id' = 'id',
  ): Promise<Changes> {
    const metaKey = `cursor:${table}`;
    const cursor = await this.store.getMeta(metaKey);
    const since = cursor ? new Date(new Date(cursor).getTime() - OVERLAP_MS).toISOString() : '1970-01-01T00:00:00Z';
    const rows: Row[] = [];
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await this.db.from(table).select().gte(column, since)
        .order(column, { ascending: true }).order(tiebreak, { ascending: true }).range(from, from + PAGE - 1);
      if (error) throw error;
      rows.push(...(data as Row[]));
      if (data.length < PAGE) break;
    }
    return { rows, metaKey, cursor: (rows.at(-1)?.[column] as string | undefined) ?? null };
  }

  /** Call only once the rows are stored. Moving on earlier would skip them for good if the sync is cut off. */
  private async saveCursor({ metaKey, cursor }: Changes): Promise<void> {
    if (cursor) await this.store.setMeta(metaKey, cursor);
  }
}
