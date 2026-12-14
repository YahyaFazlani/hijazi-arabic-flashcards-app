import { arabicKey, emptyState, replay, type Card, type CardState, type Deck, type Grade, type Review } from '@kilma/core';
import type { SQLiteDatabase } from 'expo-sqlite';

interface DeckRow { id: string; name: string; created_at: string; updated_at: string }
interface CardRow {
  id: string; deck_id: string; arabic: string; translit: string; english: string;
  example_ar: string; example_en: string; accepted_answers: string; source: string;
  created_at: string; updated_at: string;
}
interface ReviewRow { id: string; card_id: string; grade: string; reviewed_at: string; source: string }
interface StateRow {
  card_id: string; due: string | null; stability: number; stability_fast: number;
  difficulty: number; reps: number; lapses: number; last_review: string | null;
}

const toDeck = (r: DeckRow): Deck => ({ id: r.id, name: r.name, createdAt: r.created_at, updatedAt: r.updated_at });
const toCard = (r: CardRow): Card => ({
  id: r.id, deckId: r.deck_id, arabic: r.arabic, translit: r.translit, english: r.english,
  exampleAr: r.example_ar, exampleEn: r.example_en, acceptedAnswers: JSON.parse(r.accepted_answers) as string[],
  source: r.source as Card['source'], createdAt: r.created_at, updatedAt: r.updated_at,
});
const toReview = (r: ReviewRow): Review => ({
  id: r.id, cardId: r.card_id, grade: r.grade as Grade, reviewedAt: r.reviewed_at, source: r.source as Review['source'],
});
const toState = (r: StateRow): CardState => ({
  cardId: r.card_id, due: r.due, stability: r.stability, stabilityFast: r.stability_fast,
  difficulty: r.difficulty, reps: r.reps, lapses: r.lapses, lastReview: r.last_review,
});

export class DuplicateWordError extends Error {
  constructor(readonly arabic: string) {
    super(`${arabic} is already in your words`);
  }
}

export interface NewWord {
  deckName: string;
  arabic: string;
  english: string;
  translit?: string;
  exampleAr?: string;
  exampleEn?: string;
}

/**
 * The phone's full copy of the deck. Everything the UI shows reads from here, so practice never
 * waits on the network. Rows changed on the phone are flagged dirty until sync uploads them.
 */
export class LocalStore {
  constructor(private readonly db: SQLiteDatabase, private readonly newId: () => string) {}

  // ---- reads -------------------------------------------------------------

  async decks(): Promise<Deck[]> {
    return (await this.db.getAllAsync<DeckRow>('SELECT * FROM decks ORDER BY created_at')).map(toDeck);
  }

  async cards(): Promise<Card[]> {
    return (await this.db.getAllAsync<CardRow>('SELECT * FROM cards ORDER BY created_at DESC')).map(toCard);
  }

  async states(): Promise<Map<string, CardState>> {
    const rows = await this.db.getAllAsync<StateRow>('SELECT * FROM card_state');
    return new Map(rows.map((r) => [r.card_id, toState(r)]));
  }

  async card(id: string): Promise<Card | null> {
    const row = await this.db.getFirstAsync<CardRow>('SELECT * FROM cards WHERE id = ?', id);
    return row ? toCard(row) : null;
  }

  // ---- local writes ------------------------------------------------------

  /** Saves a review and its new FSRS state in one transaction, before anything else happens. */
  async recordReview(cardId: string, grade: Grade, at: Date = new Date()): Promise<CardState> {
    const review: Review = { id: this.newId(), cardId, grade, reviewedAt: at.toISOString(), source: 'app' };
    let state: CardState = emptyState(cardId);
    await this.db.withExclusiveTransactionAsync(async (txn) => {
      await txn.runAsync(
        'INSERT INTO reviews (id, card_id, grade, reviewed_at, source, dirty) VALUES (?, ?, ?, ?, ?, 1)',
        review.id, review.cardId, review.grade, review.reviewedAt, review.source,
      );
      const log = (await txn.getAllAsync<ReviewRow>('SELECT * FROM reviews WHERE card_id = ?', cardId)).map(toReview);
      state = await replay(cardId, log);
      await this.writeState(txn, state);
    });
    return state;
  }

  async addWord(word: NewWord): Promise<Card> {
    const key = arabicKey(word.arabic);
    const clash = await this.db.getFirstAsync<{ id: string }>('SELECT id FROM cards WHERE arabic_key = ?', key);
    if (clash) throw new DuplicateWordError(word.arabic.trim());

    const now = new Date().toISOString();
    const english = word.english.trim();
    let card: Card | null = null;
    await this.db.withExclusiveTransactionAsync(async (txn) => {
      const deckName = word.deckName.trim();
      let deck = await txn.getFirstAsync<DeckRow>('SELECT * FROM decks WHERE name = ? COLLATE NOCASE', deckName);
      if (!deck) {
        deck = { id: this.newId(), name: deckName, created_at: now, updated_at: now };
        await txn.runAsync(
          'INSERT INTO decks (id, name, created_at, updated_at, dirty) VALUES (?, ?, ?, ?, 1)',
          deck.id, deck.name, now, now,
        );
      }
      card = {
        id: this.newId(), deckId: deck.id, arabic: word.arabic.trim(), translit: word.translit?.trim() ?? '',
        english, exampleAr: word.exampleAr?.trim() ?? '', exampleEn: word.exampleEn?.trim() ?? '',
        acceptedAnswers: [english], source: 'app', createdAt: now, updatedAt: now,
      };
      await txn.runAsync(
        `INSERT INTO cards (id, deck_id, arabic, arabic_key, translit, english, example_ar, example_en,
           accepted_answers, source, created_at, updated_at, dirty)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
        card.id, card.deckId, card.arabic, key, card.translit, card.english, card.exampleAr, card.exampleEn,
        JSON.stringify(card.acceptedAnswers), card.source, now, now,
      );
    });
    return card!;
  }

  // ---- sync support ------------------------------------------------------

  async dirtyDecks(): Promise<Deck[]> {
    return (await this.db.getAllAsync<DeckRow>('SELECT * FROM decks WHERE dirty = 1')).map(toDeck);
  }

  async dirtyCards(): Promise<(Card & { arabicKey: string })[]> {
    const rows = await this.db.getAllAsync<CardRow & { arabic_key: string }>('SELECT * FROM cards WHERE dirty = 1');
    return rows.map((r) => ({ ...toCard(r), arabicKey: r.arabic_key }));
  }

  async dirtyReviews(limit = 500): Promise<Review[]> {
    return (await this.db.getAllAsync<ReviewRow>('SELECT * FROM reviews WHERE dirty = 1 LIMIT ?', limit)).map(toReview);
  }

  async markClean(table: 'decks' | 'cards' | 'reviews', ids: string[]): Promise<void> {
    if (ids.length === 0) return;
    await this.db.runAsync(`UPDATE ${table} SET dirty = 0 WHERE id IN (${ids.map(() => '?').join(',')})`, ...ids);
  }

  /** The server already had a deck with this name under another id: adopt the server's id. */
  async remapDeck(localId: string, serverId: string): Promise<void> {
    if (localId === serverId) return;
    await this.db.withExclusiveTransactionAsync(async (txn) => {
      await txn.runAsync('UPDATE cards SET deck_id = ? WHERE deck_id = ?', serverId, localId);
      const serverCopy = await txn.getFirstAsync<{ id: string }>('SELECT id FROM decks WHERE id = ?', serverId);
      if (serverCopy) await txn.runAsync('DELETE FROM decks WHERE id = ?', localId);
      else await txn.runAsync('UPDATE decks SET id = ? WHERE id = ?', serverId, localId);
    });
  }

  /** The server already had this word under another id: move local reviews onto it and drop the copy. */
  async remapCard(localId: string, serverId: string): Promise<void> {
    await this.db.withExclusiveTransactionAsync(async (txn) => {
      await txn.runAsync('UPDATE reviews SET card_id = ? WHERE card_id = ?', serverId, localId);
      await txn.runAsync('DELETE FROM cards WHERE id = ?', localId);
      await txn.runAsync('DELETE FROM card_state WHERE card_id = ?', localId);
    });
  }

  async upsertRemote(decks: Deck[], cards: (Card & { arabicKey: string })[], reviews: Review[]): Promise<void> {
    await this.db.withExclusiveTransactionAsync(async (txn) => {
      for (const d of decks) {
        await txn.runAsync(
          `INSERT INTO decks (id, name, created_at, updated_at, dirty) VALUES (?, ?, ?, ?, 0)
           ON CONFLICT(id) DO UPDATE SET name = excluded.name, updated_at = excluded.updated_at, dirty = 0`,
          d.id, d.name, d.createdAt, d.updatedAt,
        );
      }
      for (const c of cards) {
        // A server card can share a key with an unsynced local copy; the server's wins.
        const local = await txn.getFirstAsync<{ id: string }>('SELECT id FROM cards WHERE arabic_key = ? AND id != ?', c.arabicKey, c.id);
        if (local) {
          await txn.runAsync('UPDATE reviews SET card_id = ? WHERE card_id = ?', c.id, local.id);
          await txn.runAsync('DELETE FROM cards WHERE id = ?', local.id);
          await txn.runAsync('DELETE FROM card_state WHERE card_id = ?', local.id);
        }
        await txn.runAsync(
          `INSERT INTO cards (id, deck_id, arabic, arabic_key, translit, english, example_ar, example_en,
             accepted_answers, source, created_at, updated_at, dirty)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)
           ON CONFLICT(id) DO UPDATE SET deck_id = excluded.deck_id, arabic = excluded.arabic,
             arabic_key = excluded.arabic_key, translit = excluded.translit, english = excluded.english,
             example_ar = excluded.example_ar, example_en = excluded.example_en,
             accepted_answers = excluded.accepted_answers, updated_at = excluded.updated_at, dirty = 0`,
          c.id, c.deckId, c.arabic, c.arabicKey, c.translit, c.english, c.exampleAr, c.exampleEn,
          JSON.stringify(c.acceptedAnswers), c.source, c.createdAt, c.updatedAt,
        );
      }
      for (const r of reviews) {
        await txn.runAsync(
          `INSERT INTO reviews (id, card_id, grade, reviewed_at, source, dirty) VALUES (?, ?, ?, ?, ?, 0)
           ON CONFLICT(id) DO UPDATE SET dirty = 0`,
          r.id, r.cardId, r.grade, r.reviewedAt, r.source,
        );
      }
    });
  }

  /** Recomputes FSRS state from the merged review log for the given cards. */
  async recomputeStates(cardIds: string[]): Promise<void> {
    for (const cardId of new Set(cardIds)) {
      const log = (await this.db.getAllAsync<ReviewRow>('SELECT * FROM reviews WHERE card_id = ?', cardId)).map(toReview);
      await this.writeState(this.db, await replay(cardId, log));
    }
  }

  async getMeta(key: string): Promise<string | null> {
    return (await this.db.getFirstAsync<{ value: string }>('SELECT value FROM meta WHERE key = ?', key))?.value ?? null;
  }

  async setMeta(key: string, value: string): Promise<void> {
    await this.db.runAsync(
      'INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', key, value,
    );
  }

  private async writeState(db: Pick<SQLiteDatabase, 'runAsync'>, s: CardState): Promise<void> {
    await db.runAsync(
      `INSERT INTO card_state (card_id, due, stability, stability_fast, difficulty, reps, lapses, last_review)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(card_id) DO UPDATE SET due = excluded.due, stability = excluded.stability,
         stability_fast = excluded.stability_fast, difficulty = excluded.difficulty, reps = excluded.reps,
         lapses = excluded.lapses, last_review = excluded.last_review`,
      s.cardId, s.due, s.stability, s.stabilityFast, s.difficulty, s.reps, s.lapses, s.lastReview,
    );
  }
}
