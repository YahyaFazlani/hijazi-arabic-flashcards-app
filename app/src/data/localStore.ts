import {
  acceptedAnswersFor, arabicKey, emptyState, itemKey, planToday, replay, studyItems,
  type Card, type CardState, type Deck, type Direction, type Grade, type PracticeMode, type Review,
} from '@kilma/core';
import type { SQLiteDatabase } from 'expo-sqlite';

interface DeckRow { id: string; name: string; created_at: string; updated_at: string }
interface CardRow {
  id: string; deck_id: string; arabic: string; translit: string; english: string;
  example_ar: string; example_en: string; accepted_answers: string;
  memory_cue: string; image_file: string; source: string;
  created_at: string; updated_at: string;
}
interface ReviewRow { id: string; card_id: string; direction: string; grade: string; reviewed_at: string; source: string }
interface StateRow {
  card_id: string; direction: string; due: string | null; stability: number; stability_fast: number;
  difficulty: number; reps: number; lapses: number;
  first_review: string | null; last_review: string | null;
}

type Db = Pick<SQLiteDatabase, 'runAsync' | 'getFirstAsync' | 'getAllAsync'>;

const toDeck = (r: DeckRow): Deck => ({ id: r.id, name: r.name, createdAt: r.created_at, updatedAt: r.updated_at });
const toCard = (r: CardRow): Card => ({
  id: r.id, deckId: r.deck_id, arabic: r.arabic, translit: r.translit, english: r.english,
  exampleAr: r.example_ar, exampleEn: r.example_en, acceptedAnswers: JSON.parse(r.accepted_answers) as string[],
  memoryCue: r.memory_cue, imageFile: r.image_file,
  source: r.source as Card['source'], createdAt: r.created_at, updatedAt: r.updated_at,
});
const toReview = (r: ReviewRow): Review => ({
  id: r.id, cardId: r.card_id, direction: r.direction as Direction, grade: r.grade as Grade, reviewedAt: r.reviewed_at, source: r.source as Review['source'],
});
const toState = (r: StateRow): CardState => ({
  cardId: r.card_id, direction: r.direction as Direction, due: r.due, stability: r.stability, stabilityFast: r.stability_fast,
  difficulty: r.difficulty, reps: r.reps, lapses: r.lapses,
  firstReview: r.first_review, lastReview: r.last_review,
});
const BOTH_WAYS: Direction[] = ['ar_en', 'en_ar'];
const PRACTICE_MODE_KEY = 'practice_mode';
const STATES_STALE_KEY = 'states_stale';
const placeholders = (n: number): string => Array.from({ length: n }, () => '?').join(',');

export class DuplicateWordError extends Error {
  constructor(readonly arabic: string) {
    super(`${arabic} is already in your words`);
  }
}

export class DuplicateDeckError extends Error {
  constructor(readonly name: string) {
    super(`You already have a deck called ${name}`);
  }
}

/** Everything a person can type for a word. */
export interface WordFields {
  deckName: string;
  arabic: string;
  english: string;
  translit?: string;
  exampleAr?: string;
  exampleEn?: string;
  /** Other English answers that count as right; the main meaning always does. */
  acceptedAnswers?: string[];
  memoryCue?: string;
  /** Name of the word's picture in the pictures folder; empty or missing means no picture. */
  imageFile?: string;
}

/** An edited or new word to upload. The flags say whether its cue or picture was changed on this phone. */
export interface DirtyCard extends Card { arabicKey: string; cueChanged: boolean; imageChanged: boolean }

export type DeletableTable = 'decks' | 'cards' | 'reviews';
export interface Tombstone { tableName: DeletableTable; rowId: string }
/** What's left to practise today: words due for review, and new ones within the daily limit. */
export interface TodayCounts { review: number; fresh: number }
export interface DeckSummary extends TodayCounts { deck: Deck; words: number }
/** `total` isn't the sum of the decks: they share one daily limit on new words. */
export interface TodaySummary { total: TodayCounts; decks: DeckSummary[] }

/**
 * The phone's full copy of the deck. Everything the UI shows reads from here, so practice never
 * waits on the network. Rows changed on the phone are flagged dirty until sync uploads them, and
 * rows deleted on the phone wait in pending_deletes until sync deletes them on the server.
 */
export class LocalStore {
  constructor(private readonly db: SQLiteDatabase, private readonly newId: () => string) {}

  // ---- reads -------------------------------------------------------------

  async decks(): Promise<Deck[]> {
    return (await this.db.getAllAsync<DeckRow>('SELECT * FROM decks ORDER BY created_at')).map(toDeck);
  }

  async deck(id: string): Promise<Deck | null> {
    const row = await this.db.getFirstAsync<DeckRow>('SELECT * FROM decks WHERE id = ?', id);
    return row ? toDeck(row) : null;
  }

  async cards(): Promise<Card[]> {
    return (await this.db.getAllAsync<CardRow>('SELECT * FROM cards ORDER BY created_at DESC')).map(toCard);
  }

  /** Every reviewed (word, direction) state, keyed by itemKey(cardId, direction). */
  async states(): Promise<Map<string, CardState>> {
    const rows = await this.db.getAllAsync<StateRow>('SELECT * FROM card_state');
    return new Map(rows.map((r) => [itemKey(r.card_id, r.direction as Direction), toState(r)]));
  }

  async card(id: string): Promise<Card | null> {
    const row = await this.db.getFirstAsync<CardRow>('SELECT * FROM cards WHERE id = ?', id);
    return row ? toCard(row) : null;
  }

  async state(cardId: string, direction: Direction): Promise<CardState> {
    const row = await this.db.getFirstAsync<StateRow>(
      'SELECT * FROM card_state WHERE card_id = ? AND direction = ?', cardId, direction,
    );
    return row ? toState(row) : emptyState(cardId, direction);
  }

  /** What's left to practise today in the given practice mode, overall and per deck. */
  async todaySummary(mode: PracticeMode, now: Date = new Date()): Promise<TodaySummary> {
    const [decks, cards, states] = await Promise.all([this.decks(), this.cards(), this.states()]);
    const countsOf = (some: Card[]): TodayCounts => {
      const { reviews, fresh } = planToday(studyItems(some, mode), states, now);
      return { review: reviews.length, fresh: fresh.length };
    };
    return {
      total: countsOf(cards),
      decks: decks.map((deck) => {
        const inDeck = cards.filter((c) => c.deckId === deck.id);
        return { deck, words: inDeck.length, ...countsOf(inDeck) };
      }),
    };
  }

  /** Which way practice asks, as last chosen on this phone. */
  async practiceMode(): Promise<PracticeMode> {
    const saved = await this.getMeta(PRACTICE_MODE_KEY);
    return saved === 'en_ar' || saved === 'mixed' ? saved : 'ar_en';
  }

  async setPracticeMode(mode: PracticeMode): Promise<void> {
    await this.setMeta(PRACTICE_MODE_KEY, mode);
  }

  // ---- local writes ------------------------------------------------------

  /** Saves a review and its new FSRS state in one transaction, before anything else happens. */
  async recordReview(
    cardId: string, direction: Direction, grade: Grade, at: Date = new Date(),
  ): Promise<{ reviewId: string; state: CardState }> {
    const review: Review = { id: this.newId(), cardId, direction, grade, reviewedAt: at.toISOString(), source: 'app' };
    let state: CardState = emptyState(cardId, direction);
    await this.db.withExclusiveTransactionAsync(async (txn) => {
      await txn.runAsync(
        'INSERT INTO reviews (id, card_id, direction, grade, reviewed_at, source, dirty) VALUES (?, ?, ?, ?, ?, ?, 1)',
        review.id, review.cardId, review.direction, review.grade, review.reviewedAt, review.source,
      );
      state = await this.recompute(txn, cardId, direction);
    });
    return { reviewId: review.id, state };
  }

  /** Takes back a review (a mis-swipe). Returns the card's state without it. */
  async undoReview(reviewId: string): Promise<CardState | null> {
    let state: CardState | null = null;
    await this.db.withExclusiveTransactionAsync(async (txn) => {
      const review = await txn.getFirstAsync<ReviewRow & { dirty: number }>('SELECT * FROM reviews WHERE id = ?', reviewId);
      if (!review) return;
      await txn.runAsync('DELETE FROM reviews WHERE id = ?', reviewId);
      // A review that never reached the server has nothing to delete there.
      if (!review.dirty) await this.queueDelete(txn, 'reviews', reviewId);
      state = await this.recompute(txn, review.card_id, review.direction as Direction);
    });
    return state;
  }

  async addWord(word: WordFields): Promise<Card> {
    const key = arabicKey(word.arabic);
    const clash = await this.db.getFirstAsync<{ id: string }>('SELECT id FROM cards WHERE arabic_key = ?', key);
    if (clash) throw new DuplicateWordError(word.arabic.trim());

    const now = new Date().toISOString();
    let card: Card | null = null;
    await this.db.withExclusiveTransactionAsync(async (txn) => {
      const deck = await this.deckByName(txn, word.deckName, now);
      card = { id: this.newId(), deckId: deck.id, ...this.cleanFields(word), source: 'app', createdAt: now, updatedAt: now };
      await txn.runAsync(
        `INSERT INTO cards (id, deck_id, arabic, arabic_key, translit, english, example_ar, example_en,
           accepted_answers, memory_cue, image_file, source, created_at, updated_at, dirty, cue_dirty, image_dirty)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 1, 1)`,
        card.id, card.deckId, card.arabic, key, card.translit, card.english, card.exampleAr, card.exampleEn,
        JSON.stringify(card.acceptedAnswers), card.memoryCue, card.imageFile, card.source, now, now,
      );
      await this.queueUpload(txn, '', card.imageFile);
    });
    return card!;
  }

  /** Saves edits to a word, including moving it to another (possibly new) deck. Its reviews stay. */
  async updateWord(id: string, word: WordFields): Promise<void> {
    const key = arabicKey(word.arabic);
    const clash = await this.db.getFirstAsync<{ id: string }>('SELECT id FROM cards WHERE arabic_key = ? AND id != ?', key, id);
    if (clash) throw new DuplicateWordError(word.arabic.trim());

    const now = new Date().toISOString();
    await this.db.withExclusiveTransactionAsync(async (txn) => {
      const deck = await this.deckByName(txn, word.deckName, now);
      const f = this.cleanFields(word);
      const before = await txn.getFirstAsync<{ image_file: string }>('SELECT image_file FROM cards WHERE id = ?', id);
      await txn.runAsync(
        `UPDATE cards SET deck_id = ?, arabic = ?, arabic_key = ?, translit = ?, english = ?, example_ar = ?,
           example_en = ?, accepted_answers = ?, cue_dirty = (cue_dirty OR memory_cue != ?),
           image_dirty = (image_dirty OR image_file != ?), memory_cue = ?, image_file = ?, updated_at = ?, dirty = 1
         WHERE id = ?`,
        deck.id, f.arabic, key, f.translit, f.english, f.exampleAr, f.exampleEn, JSON.stringify(f.acceptedAnswers),
        f.memoryCue, f.imageFile, f.memoryCue, f.imageFile, now, id,
      );
      await this.queueUpload(txn, before?.image_file ?? '', f.imageFile);
    });
  }

  async deleteWord(id: string): Promise<void> {
    await this.db.withExclusiveTransactionAsync(async (txn) => {
      await this.removeCards(txn, [id]);
      await this.queueDelete(txn, 'cards', id);
    });
  }

  async renameDeck(id: string, name: string): Promise<void> {
    const trimmed = name.trim();
    const clash = await this.db.getFirstAsync<{ id: string }>(
      'SELECT id FROM decks WHERE name = ? COLLATE NOCASE AND id != ?', trimmed, id,
    );
    if (clash) throw new DuplicateDeckError(trimmed);
    await this.db.runAsync(
      'UPDATE decks SET name = ?, updated_at = ?, dirty = 1 WHERE id = ?', trimmed, new Date().toISOString(), id,
    );
  }

  /** Deletes the deck and every word in it. The server's cascade does the same on its side. */
  async deleteDeck(id: string): Promise<void> {
    await this.db.withExclusiveTransactionAsync(async (txn) => {
      await this.removeDeck(txn, id);
      await this.queueDelete(txn, 'decks', id);
    });
  }

  // ---- sync support ------------------------------------------------------

  async dirtyDecks(): Promise<Deck[]> {
    return (await this.db.getAllAsync<DeckRow>('SELECT * FROM decks WHERE dirty = 1')).map(toDeck);
  }

  async dirtyCards(): Promise<DirtyCard[]> {
    const rows = await this.db.getAllAsync<CardRow & { arabic_key: string; cue_dirty: number; image_dirty: number }>('SELECT * FROM cards WHERE dirty = 1');
    return rows.map((r) => ({
      ...toCard(r), arabicKey: r.arabic_key, cueChanged: r.cue_dirty === 1, imageChanged: r.image_dirty === 1,
    }));
  }

  async dirtyReviews(limit = 500): Promise<Review[]> {
    return (await this.db.getAllAsync<ReviewRow>('SELECT * FROM reviews WHERE dirty = 1 LIMIT ?', limit)).map(toReview);
  }

  async markClean(table: 'decks' | 'cards' | 'reviews', ids: string[]): Promise<void> {
    if (ids.length === 0) return;
    const flags = table === 'cards' ? 'dirty = 0, cue_dirty = 0, image_dirty = 0' : 'dirty = 0';
    await this.db.runAsync(`UPDATE ${table} SET ${flags} WHERE id IN (${placeholders(ids.length)})`, ...ids);
  }

  async pendingDeletes(): Promise<Tombstone[]> {
    const rows = await this.db.getAllAsync<{ table_name: DeletableTable; row_id: string }>('SELECT * FROM pending_deletes');
    return rows.map((r) => ({ tableName: r.table_name, rowId: r.row_id }));
  }

  async clearPendingDeletes(items: Tombstone[]): Promise<void> {
    for (const t of items) {
      await this.db.runAsync('DELETE FROM pending_deletes WHERE table_name = ? AND row_id = ?', t.tableName, t.rowId);
    }
  }

  /** Something was deleted elsewhere (ChatGPT or another device): remove it and what depends on it here. */
  async applyRemoteDeletions(tombstones: Tombstone[]): Promise<void> {
    if (tombstones.length === 0) return;
    await this.db.withExclusiveTransactionAsync(async (txn) => {
      const touched = new Set<string>();
      for (const t of tombstones) {
        if (t.tableName === 'decks') await this.removeDeck(txn, t.rowId);
        if (t.tableName === 'cards') await this.removeCards(txn, [t.rowId]);
        if (t.tableName === 'reviews') {
          const review = await txn.getFirstAsync<{ card_id: string }>('SELECT card_id FROM reviews WHERE id = ?', t.rowId);
          await txn.runAsync('DELETE FROM reviews WHERE id = ?', t.rowId);
          if (review) touched.add(review.card_id);
        }
        await txn.runAsync('DELETE FROM pending_deletes WHERE table_name = ? AND row_id = ?', t.tableName, t.rowId);
      }
      for (const cardId of touched) {
        if (await txn.getFirstAsync('SELECT id FROM cards WHERE id = ?', cardId)) await this.recomputeCard(txn, cardId);
      }
    });
  }

  /** Pictures added on this phone whose files haven't been uploaded yet. */
  async pendingUploads(): Promise<string[]> {
    return (await this.db.getAllAsync<{ file: string }>('SELECT file FROM image_uploads')).map((r) => r.file);
  }

  async clearUpload(file: string): Promise<void> {
    await this.db.runAsync('DELETE FROM image_uploads WHERE file = ?', file);
  }

  async imageFilesInUse(): Promise<string[]> {
    const rows = await this.db.getAllAsync<{ image_file: string }>(`SELECT image_file FROM cards WHERE image_file != ''`);
    return rows.map((r) => r.image_file);
  }

  /** True while anything made on this phone hasn't reached the server yet. */
  async hasUnsyncedChanges(): Promise<boolean> {
    const row = await this.db.getFirstAsync<{ n: number }>(
      `SELECT (SELECT COUNT(*) FROM decks WHERE dirty = 1) + (SELECT COUNT(*) FROM cards WHERE dirty = 1)
        + (SELECT COUNT(*) FROM reviews WHERE dirty = 1) + (SELECT COUNT(*) FROM pending_deletes)
        + (SELECT COUNT(*) FROM image_uploads) AS n`,
    );
    return (row?.n ?? 0) > 0;
  }

  /** Clears the phone's copy, e.g. on sign-out, so the next account starts empty. */
  async wipe(): Promise<void> {
    await this.db.withExclusiveTransactionAsync(async (txn) => {
      for (const table of ['reviews', 'card_state', 'cards', 'decks', 'pending_deletes', 'image_uploads', 'meta']) {
        await txn.runAsync(`DELETE FROM ${table}`);
      }
    });
  }

  /** The server already had a deck with this name under another id: adopt the server's id. */
  async remapDeck(localId: string, serverId: string): Promise<void> {
    if (localId === serverId) return;
    await this.db.withExclusiveTransactionAsync(async (txn) => {
      // Dirty so the cards' new deck reaches the server too.
      await txn.runAsync('UPDATE cards SET deck_id = ?, dirty = 1 WHERE deck_id = ?', serverId, localId);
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
             accepted_answers, memory_cue, image_file, source, created_at, updated_at, dirty)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)
           ON CONFLICT(id) DO UPDATE SET deck_id = excluded.deck_id, arabic = excluded.arabic,
             arabic_key = excluded.arabic_key, translit = excluded.translit, english = excluded.english,
             example_ar = excluded.example_ar, example_en = excluded.example_en,
             accepted_answers = excluded.accepted_answers, memory_cue = excluded.memory_cue,
             image_file = excluded.image_file, updated_at = excluded.updated_at, dirty = 0, cue_dirty = 0, image_dirty = 0`,
          c.id, c.deckId, c.arabic, c.arabicKey, c.translit, c.english, c.exampleAr, c.exampleEn,
          JSON.stringify(c.acceptedAnswers), c.memoryCue, c.imageFile, c.source, c.createdAt, c.updatedAt,
        );
      }
      for (const r of reviews) {
        await txn.runAsync(
          `INSERT INTO reviews (id, card_id, direction, grade, reviewed_at, source, dirty) VALUES (?, ?, ?, ?, ?, ?, 0)
           ON CONFLICT(id) DO UPDATE SET dirty = 0`,
          r.id, r.cardId, r.direction, r.grade, r.reviewedAt, r.source,
        );
      }
    });
  }

  /** Recomputes FSRS state from the merged review log for the given cards that still exist. */
  async recomputeStates(cardIds: string[]): Promise<void> {
    for (const cardId of new Set(cardIds)) {
      if (await this.db.getFirstAsync('SELECT id FROM cards WHERE id = ?', cardId)) await this.recomputeCard(this.db, cardId);
    }
  }

  /**
   * After an upgrade cleared the cached states, replays every word's reviews once. One transaction,
   * so the flag only clears once every state is back; run it before sync starts writing.
   */
  async refreshStaleStates(): Promise<void> {
    if ((await this.getMeta(STATES_STALE_KEY)) === null) return;
    await this.db.withExclusiveTransactionAsync(async (txn) => {
      const cards = await txn.getAllAsync<{ id: string }>('SELECT id FROM cards');
      for (const card of cards) await this.recomputeCard(txn, card.id);
      await txn.runAsync('DELETE FROM meta WHERE key = ?', STATES_STALE_KEY);
    });
  }

  async getMeta(key: string): Promise<string | null> {
    return (await this.db.getFirstAsync<{ value: string }>('SELECT value FROM meta WHERE key = ?', key))?.value ?? null;
  }

  async setMeta(key: string, value: string): Promise<void> {
    await this.db.runAsync(
      'INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', key, value,
    );
  }

  // ---- helpers -----------------------------------------------------------

  private cleanFields(word: WordFields) {
    const english = word.english.trim();
    return {
      arabic: word.arabic.trim(),
      translit: word.translit?.trim() ?? '',
      english,
      exampleAr: word.exampleAr?.trim() ?? '',
      exampleEn: word.exampleEn?.trim() ?? '',
      acceptedAnswers: acceptedAnswersFor(english, word.acceptedAnswers),
      memoryCue: word.memoryCue?.trim() ?? '',
      imageFile: word.imageFile ?? '',
    };
  }

  /** The deck with this name (any case), created if it doesn't exist yet. */
  private async deckByName(db: Db, name: string, now: string): Promise<Deck> {
    const trimmed = name.trim();
    const existing = await db.getFirstAsync<DeckRow>('SELECT * FROM decks WHERE name = ? COLLATE NOCASE', trimmed);
    if (existing) return toDeck(existing);
    const deck: Deck = { id: this.newId(), name: trimmed, createdAt: now, updatedAt: now };
    await db.runAsync(
      'INSERT INTO decks (id, name, created_at, updated_at, dirty) VALUES (?, ?, ?, ?, 1)', deck.id, deck.name, now, now,
    );
    return deck;
  }

  private async removeDeck(db: Db, deckId: string): Promise<void> {
    const cards = await db.getAllAsync<{ id: string }>('SELECT id FROM cards WHERE deck_id = ?', deckId);
    await this.removeCards(db, cards.map((c) => c.id));
    await db.runAsync('DELETE FROM decks WHERE id = ?', deckId);
  }

  /** Removes cards with their reviews and cached state. Unsynced reviews go too: they'd point at nothing. */
  private async removeCards(db: Db, ids: string[]): Promise<void> {
    if (ids.length === 0) return;
    const list = placeholders(ids.length);
    await db.runAsync(`DELETE FROM reviews WHERE card_id IN (${list})`, ...ids);
    await db.runAsync(`DELETE FROM card_state WHERE card_id IN (${list})`, ...ids);
    await db.runAsync(`DELETE FROM cards WHERE id IN (${list})`, ...ids);
  }

  private async queueDelete(db: Db, table: DeletableTable, id: string): Promise<void> {
    await db.runAsync('INSERT OR IGNORE INTO pending_deletes (table_name, row_id) VALUES (?, ?)', table, id);
  }

  /** A word's picture changed from `before` to `after`: the old file no longer needs uploading, the new one does. */
  private async queueUpload(db: Db, before: string, after: string): Promise<void> {
    if (before === after) return;
    await db.runAsync('DELETE FROM image_uploads WHERE file = ?', before);
    if (after) await db.runAsync('INSERT OR IGNORE INTO image_uploads (file) VALUES (?)', after);
  }

  private async recomputeCard(db: Db, cardId: string): Promise<void> {
    for (const direction of BOTH_WAYS) await this.recompute(db, cardId, direction);
  }

  /** Replays one direction's reviews. A direction never practised has no row: it reads as new. */
  private async recompute(db: Db, cardId: string, direction: Direction): Promise<CardState> {
    const log = (await db.getAllAsync<ReviewRow>(
      'SELECT * FROM reviews WHERE card_id = ? AND direction = ?', cardId, direction,
    )).map(toReview);
    const state = await replay(cardId, log, direction);
    if (log.length === 0) {
      await db.runAsync('DELETE FROM card_state WHERE card_id = ? AND direction = ?', cardId, direction);
      return state;
    }
    await db.runAsync(
      `INSERT INTO card_state (card_id, direction, due, stability, stability_fast, difficulty, reps, lapses, first_review, last_review)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(card_id, direction) DO UPDATE SET due = excluded.due, stability = excluded.stability,
         stability_fast = excluded.stability_fast, difficulty = excluded.difficulty, reps = excluded.reps,
         lapses = excluded.lapses, first_review = excluded.first_review, last_review = excluded.last_review`,
      state.cardId, direction, state.due, state.stability, state.stabilityFast, state.difficulty, state.reps, state.lapses,
      state.firstReview, state.lastReview,
    );
    return state;
  }
}
