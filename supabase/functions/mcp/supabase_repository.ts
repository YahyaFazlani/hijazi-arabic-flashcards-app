import type { SupabaseClient } from '@supabase/supabase-js';
import type { Card, Deck, Review } from '@kilma/core';
import type { CardPatch, KilmaRepository, NewCard } from './repository.ts';

type Row = Record<string, unknown>;

const toDeck = (r: Row): Deck => ({
  id: r.id as string,
  name: r.name as string,
  createdAt: r.created_at as string,
  updatedAt: r.updated_at as string,
});

const toCard = (r: Row): Card => ({
  id: r.id as string,
  deckId: r.deck_id as string,
  arabic: r.arabic as string,
  translit: r.translit as string,
  english: r.english as string,
  exampleAr: r.example_ar as string,
  exampleEn: r.example_en as string,
  acceptedAnswers: r.accepted_answers as string[],
  memoryCue: r.memory_cue as string,
  imageFile: r.image_file as string,
  source: r.source as Card['source'],
  createdAt: r.created_at as string,
  updatedAt: r.updated_at as string,
});

const toReview = (r: Row): Review => ({
  id: r.id as string,
  cardId: r.card_id as string,
  grade: r.grade as Review['grade'],
  reviewedAt: r.reviewed_at as string,
  source: r.source as Review['source'],
  direction: (r.direction as Review['direction']) ?? 'ar_en',
});

function check<T>(result: { data: T | null; error: { message: string } | null }): NonNullable<T> | null {
  if (result.error) throw new Error(result.error.message);
  return result.data ?? null;
}

/** Service-role client acting for one owner, so every query filters on user_id explicitly. */
export class SupabaseKilmaRepository implements KilmaRepository {
  constructor(private readonly db: SupabaseClient, private readonly userId: string) {}

  async findOrCreateDeck(name: string): Promise<Deck> {
    const row = check(
      await this.db.from('decks')
        .upsert({ user_id: this.userId, name: name.trim() }, { onConflict: 'user_id,name', ignoreDuplicates: false })
        .select()
        .single(),
    );
    if (!row) throw new Error(`Could not create deck ${name}`);
    return toDeck(row as Row);
  }

  async listDecks(): Promise<Deck[]> {
    const rows = check(await this.db.from('decks').select().eq('user_id', this.userId).order('name'));
    return ((rows ?? []) as Row[]).map(toDeck);
  }

  async renameDeck(id: string, name: string): Promise<Deck> {
    const row = check(
      await this.db.from('decks').update({ name: name.trim() }).eq('user_id', this.userId).eq('id', id).select().single(),
    );
    if (!row) throw new Error(`Deck ${id} not found`);
    return toDeck(row as Row);
  }

  async deleteDeck(id: string): Promise<void> {
    check(await this.db.from('decks').delete().eq('user_id', this.userId).eq('id', id));
  }

  async cardIdByArabicKey(key: string): Promise<string | null> {
    const row = check(
      await this.db.from('cards').select('id').eq('user_id', this.userId).eq('arabic_key', key).maybeSingle(),
    );
    return row ? ((row as Row).id as string) : null;
  }

  async getCards(ids: string[]): Promise<Card[]> {
    if (ids.length === 0) return [];
    const rows = check(await this.db.from('cards').select().eq('user_id', this.userId).in('id', ids));
    return ((rows ?? []) as Row[]).map(toCard);
  }

  async updateCard(id: string, patch: CardPatch): Promise<Card> {
    const columns: Row = {};
    if (patch.deckId !== undefined) columns.deck_id = patch.deckId;
    if (patch.arabic !== undefined) columns.arabic = patch.arabic;
    if (patch.arabicKey !== undefined) columns.arabic_key = patch.arabicKey;
    if (patch.translit !== undefined) columns.translit = patch.translit;
    if (patch.english !== undefined) columns.english = patch.english;
    if (patch.exampleAr !== undefined) columns.example_ar = patch.exampleAr;
    if (patch.exampleEn !== undefined) columns.example_en = patch.exampleEn;
    if (patch.acceptedAnswers !== undefined) columns.accepted_answers = patch.acceptedAnswers;
    if (patch.memoryCue !== undefined) columns.memory_cue = patch.memoryCue;
    if (patch.imageFile !== undefined) columns.image_file = patch.imageFile;
    const row = check(
      await this.db.from('cards').update(columns).eq('user_id', this.userId).eq('id', id).select().single(),
    );
    if (!row) throw new Error(`Card ${id} not found`);
    return toCard(row as Row);
  }

  async deleteCards(ids: string[]): Promise<string[]> {
    if (ids.length === 0) return [];
    const rows = check(await this.db.from('cards').delete().eq('user_id', this.userId).in('id', ids).select('id'));
    return ((rows ?? []) as Row[]).map((r) => r.id as string);
  }

  async existingArabicKeys(keys: string[]): Promise<Set<string>> {
    if (keys.length === 0) return new Set();
    const rows = check(
      await this.db.from('cards').select('arabic_key').eq('user_id', this.userId).in('arabic_key', keys),
    );
    return new Set(((rows ?? []) as Row[]).map((r) => r.arabic_key as string));
  }

  async insertCards(cards: NewCard[]): Promise<Card[]> {
    if (cards.length === 0) return [];
    const rows = check(
      await this.db.from('cards').insert(cards.map((c) => ({
        user_id: this.userId,
        deck_id: c.deckId,
        arabic: c.arabic,
        arabic_key: c.arabicKey,
        translit: c.translit,
        english: c.english,
        example_ar: c.exampleAr,
        example_en: c.exampleEn,
        accepted_answers: c.acceptedAnswers,
        memory_cue: c.memoryCue,
        source: 'chatgpt',
      }))).select(),
    );
    return ((rows ?? []) as Row[]).map(toCard);
  }

  async listCards(filter: { deckId?: string; search?: string }): Promise<Card[]> {
    let query = this.db.from('cards').select().eq('user_id', this.userId);
    if (filter.deckId) query = query.eq('deck_id', filter.deckId);
    if (filter.search) {
      const term = filter.search.replace(/[%,()]/g, ' ').trim();
      query = query.or(`arabic.ilike.%${term}%,english.ilike.%${term}%,translit.ilike.%${term}%`);
    }
    const rows = check(await query.order('created_at', { ascending: false }));
    return ((rows ?? []) as Row[]).map(toCard);
  }

  async listReviews(cardIds: string[]): Promise<Review[]> {
    if (cardIds.length === 0) return [];
    const rows = check(
      await this.db.from('reviews').select().eq('user_id', this.userId).in('card_id', cardIds),
    );
    return ((rows ?? []) as Row[]).map(toReview);
  }

  async insertReviews(reviews: Review[]): Promise<void> {
    if (reviews.length === 0) return;
    check(
      await this.db.from('reviews').upsert(reviews.map((r) => ({
        id: r.id,
        user_id: this.userId,
        card_id: r.cardId,
        grade: r.grade,
        reviewed_at: r.reviewedAt,
        source: r.source,
        direction: r.direction,
      })), { onConflict: 'id', ignoreDuplicates: true }),
    );
  }
}
