import type { Card, Deck, Review } from '@kilma/core';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { LocalStore } from '../data/localStore';

const PAGE = 1000;
/** Re-read a little before the last cursor so rows committed slightly out of order are not missed. Upserts are idempotent. */
const OVERLAP_MS = 60_000;
const UNIQUE_VIOLATION = '23505';

type Row = Record<string, unknown>;

const rowToDeck = (r: Row): Deck => ({
  id: r.id as string, name: r.name as string, createdAt: r.created_at as string, updatedAt: r.updated_at as string,
});
const rowToCard = (r: Row): Card & { arabicKey: string } => ({
  id: r.id as string, deckId: r.deck_id as string, arabic: r.arabic as string, arabicKey: r.arabic_key as string,
  translit: r.translit as string, english: r.english as string, exampleAr: r.example_ar as string,
  exampleEn: r.example_en as string, acceptedAnswers: r.accepted_answers as string[], source: r.source as Card['source'],
  createdAt: r.created_at as string, updatedAt: r.updated_at as string,
});
const rowToReview = (r: Row): Review => ({
  id: r.id as string, cardId: r.card_id as string, grade: r.grade as Review['grade'],
  reviewedAt: r.reviewed_at as string, source: r.source as Review['source'],
});

/**
 * Two-way sync between the phone copy and Supabase.
 * Push: decks, then cards, then reviews (so foreign keys exist). Pull: everything changed since the
 * last cursor. Reviews are only ever added, and FSRS state is recomputed from the merged log, so the
 * app and ChatGPT never overwrite each other.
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
    await this.pushDecks();
    await this.pushCards(data.session.user.id);
    await this.pushReviews();
    return this.pull();
  }

  private async pushDecks(): Promise<void> {
    for (const deck of await this.store.dirtyDecks()) {
      const { data, error } = await this.db.from('decks')
        .upsert({ name: deck.name }, { onConflict: 'user_id,name' })
        .select('id')
        .single();
      if (error) throw error;
      await this.store.remapDeck(deck.id, data.id as string);
      await this.store.markClean('decks', [data.id as string]);
    }
  }

  private async pushCards(userId: string): Promise<void> {
    for (const card of await this.store.dirtyCards()) {
      const { error } = await this.db.from('cards').upsert({
        id: card.id, deck_id: card.deckId, arabic: card.arabic, arabic_key: card.arabicKey, translit: card.translit,
        english: card.english, example_ar: card.exampleAr, example_en: card.exampleEn,
        accepted_answers: card.acceptedAnswers, source: card.source, created_at: card.createdAt,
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
        batch.map((r) => ({ id: r.id, card_id: r.cardId, grade: r.grade, reviewed_at: r.reviewedAt, source: r.source })),
        { onConflict: 'id', ignoreDuplicates: true },
      );
      if (error) throw error;
      await this.store.markClean('reviews', batch.map((r) => r.id));
    }
  }

  private async pull(): Promise<boolean> {
    const decks = (await this.fetchSince('decks', 'updated_at')).map(rowToDeck);
    const cards = (await this.fetchSince('cards', 'updated_at')).map(rowToCard);
    const reviews = (await this.fetchSince('reviews', 'synced_at')).map(rowToReview);
    if (decks.length + cards.length + reviews.length === 0) return false;

    await this.store.upsertRemote(decks, cards, reviews);
    await this.store.recomputeStates([...cards.map((c) => c.id), ...reviews.map((r) => r.cardId)]);
    return true;
  }

  private async fetchSince(table: 'decks' | 'cards' | 'reviews', column: 'updated_at' | 'synced_at'): Promise<Row[]> {
    const metaKey = `cursor:${table}`;
    const cursor = await this.store.getMeta(metaKey);
    const since = cursor ? new Date(new Date(cursor).getTime() - OVERLAP_MS).toISOString() : '1970-01-01T00:00:00Z';
    const rows: Row[] = [];
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await this.db.from(table).select().gte(column, since)
        .order(column, { ascending: true }).order('id', { ascending: true }).range(from, from + PAGE - 1);
      if (error) throw error;
      rows.push(...(data as Row[]));
      if (data.length < PAGE) break;
    }
    const last = rows.at(-1);
    if (last) await this.store.setMeta(metaKey, last[column] as string);
    return rows;
  }
}
