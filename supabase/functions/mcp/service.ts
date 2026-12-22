import {
  acceptedAnswersFor, arabicKey, isDue, isNew, replayAll,
  type Card, type CardState, type Deck, type Direction, type Grade, type Review,
} from '@kilma/core';
import { KilmaError } from './errors.ts';
import type { CardPatch, KilmaRepository } from './repository.ts';

export interface WordInput {
  arabic: string;
  translit?: string;
  english: string;
  exampleAr?: string;
  exampleEn?: string;
  acceptedAnswers?: string[];
  memoryCue?: string;
}

export interface WordUpdate extends Partial<WordInput> {
  cardId: string;
  /** Move the word to this deck (created if it doesn't exist). */
  deck?: string;
}

export interface AddWordsResult {
  deck: string;
  created: Array<{ id: string; arabic: string; english: string }>;
  skippedDuplicates: string[];
}

export interface WordSummary {
  id: string;
  deck: string;
  arabic: string;
  translit: string;
  english: string;
  exampleAr: string;
  exampleEn: string;
  acceptedAnswers: string[];
  memoryCue: string;
  hasImage: boolean;
  addedAt: string;
}

/** Memory state without the ids, for one direction. */
export type DirectionProgress = Omit<CardState, 'cardId' | 'direction'>;

/** Words in one direction that are due for review, and words never practised. The app introduces new ones gradually. */
export interface DirectionCounts { review: number; new: number }

export interface DeckSummary {
  name: string;
  words: number;
  arabicToEnglish: DirectionCounts;
  englishToArabic: DirectionCounts;
}

export interface ProgressEntry {
  cardId: string;
  arabic: string;
  english: string;
  deck: string;
  /** Recognising: shown the Arabic, recalling the English. */
  arabicToEnglish: DirectionProgress;
  /** Producing: shown the English, recalling the Arabic. Usually the weaker one. */
  englishToArabic: DirectionProgress;
}

export interface ReviewInput {
  cardId: string;
  grade: Grade;
  reviewedAt?: string;
  direction?: Direction;
}

const progressOf = ({ cardId: _id, direction: _dir, ...rest }: CardState): DirectionProgress => rest;

const sameName = (a: string, b: string): boolean => a.trim().toLowerCase() === b.trim().toLowerCase();

/** The MCP use-cases. Pure orchestration over a repository so it is testable in memory. */
export class KilmaService {
  constructor(private readonly repo: KilmaRepository, private readonly newId: () => string = () => crypto.randomUUID()) {}

  async addWords(deckName: string, words: WordInput[]): Promise<AddWordsResult> {
    const deck = await this.resolveDeck(deckName);
    const existing = await this.repo.existingArabicKeys(words.map((w) => arabicKey(w.arabic)));
    const seenInBatch = new Set<string>();
    const skippedDuplicates: string[] = [];
    const toInsert = words.flatMap((w) => {
      const key = arabicKey(w.arabic);
      if (existing.has(key) || seenInBatch.has(key)) {
        skippedDuplicates.push(w.arabic);
        return [];
      }
      seenInBatch.add(key);
      return [{
        deckId: deck.id,
        arabic: w.arabic.trim(),
        arabicKey: key,
        translit: w.translit?.trim() ?? '',
        english: w.english.trim(),
        exampleAr: w.exampleAr?.trim() ?? '',
        exampleEn: w.exampleEn?.trim() ?? '',
        acceptedAnswers: acceptedAnswersFor(w.english, w.acceptedAnswers),
        memoryCue: w.memoryCue?.trim() ?? '',
      }];
    });
    const created = await this.repo.insertCards(toInsert);
    return {
      deck: deck.name,
      created: created.map((c) => ({ id: c.id, arabic: c.arabic, english: c.english })),
      skippedDuplicates,
    };
  }

  async listWords(deckName?: string, search?: string): Promise<WordSummary[]> {
    const { cards, deckNames } = await this.cardsFor(deckName, search);
    return cards.map((c) => this.summarize(c, deckNames));
  }

  async listDecks(now: Date = new Date()): Promise<DeckSummary[]> {
    const decks = await this.repo.listDecks();
    const cards = await this.repo.listCards({});
    const ids = cards.map((c) => c.id);
    const reviews = await this.repo.listReviews(ids);
    const forward = await replayAll(ids, reviews, 'ar_en');
    const reverse = await replayAll(ids, reviews, 'en_ar');
    return decks.map((d) => {
      const inDeck = cards.filter((c) => c.deckId === d.id);
      const countsOf = (states: Map<string, CardState>): DirectionCounts => ({
        review: inDeck.filter((c) => isDue(states.get(c.id), now)).length,
        new: inDeck.filter((c) => isNew(states.get(c.id))).length,
      });
      return { name: d.name, words: inDeck.length, arabicToEnglish: countsOf(forward), englishToArabic: countsOf(reverse) };
    });
  }

  async updateWord(update: WordUpdate): Promise<WordSummary> {
    const [card] = await this.repo.getCards([update.cardId]);
    if (!card) throw new KilmaError(`No word with id ${update.cardId}. Use list_words to find the right id.`);

    const patch: CardPatch = {};
    if (update.arabic !== undefined && update.arabic.trim() !== card.arabic) {
      const key = arabicKey(update.arabic);
      const clash = await this.repo.cardIdByArabicKey(key);
      if (clash && clash !== card.id) throw new KilmaError(`${update.arabic.trim()} is already in Shwaya as another word.`);
      patch.arabic = update.arabic.trim();
      patch.arabicKey = key;
    }
    if (update.translit !== undefined) patch.translit = update.translit.trim();
    if (update.exampleAr !== undefined) patch.exampleAr = update.exampleAr.trim();
    if (update.exampleEn !== undefined) patch.exampleEn = update.exampleEn.trim();
    if (update.memoryCue !== undefined) patch.memoryCue = update.memoryCue.trim();
    if (update.english !== undefined || update.acceptedAnswers !== undefined) {
      const english = update.english?.trim() || card.english;
      // Without new extras, keep the old ones but swap the old English meaning for the new one.
      const extras = update.acceptedAnswers ?? card.acceptedAnswers.filter((a) => a !== card.english);
      patch.english = english;
      patch.acceptedAnswers = acceptedAnswersFor(english, extras);
    }
    if (update.deck !== undefined) patch.deckId = (await this.resolveDeck(update.deck)).id;

    const updated = Object.keys(patch).length > 0 ? await this.repo.updateCard(card.id, patch) : card;
    const decks = await this.repo.listDecks();
    return this.summarize(updated, new Map(decks.map((d) => [d.id, d.name])));
  }

  async deleteWords(cardIds: string[]): Promise<{ deleted: string[]; notFound: string[] }> {
    const unique = [...new Set(cardIds)];
    const deleted = await this.repo.deleteCards(unique);
    const gone = new Set(deleted);
    return { deleted, notFound: unique.filter((id) => !gone.has(id)) };
  }

  async renameDeck(from: string, to: string): Promise<{ deck: string }> {
    if (!to.trim()) throw new KilmaError('The new deck name is empty.');
    const decks = await this.repo.listDecks();
    const deck = decks.find((d) => sameName(d.name, from));
    if (!deck) throw new KilmaError(`No deck called ${from}. Use list_decks to see the decks.`);
    if (decks.some((d) => d.id !== deck.id && sameName(d.name, to))) {
      throw new KilmaError(`There is already a deck called ${to.trim()}. Move its words with update_word instead.`);
    }
    return { deck: (await this.repo.renameDeck(deck.id, to)).name };
  }

  async deleteDeck(name: string): Promise<{ deck: string; wordsDeleted: number }> {
    const deck = (await this.repo.listDecks()).find((d) => sameName(d.name, name));
    if (!deck) throw new KilmaError(`No deck called ${name}. Use list_decks to see the decks.`);
    const words = await this.repo.listCards({ deckId: deck.id });
    await this.repo.deleteDeck(deck.id);
    return { deck: deck.name, wordsDeleted: words.length };
  }

  async getProgress(deckName?: string): Promise<ProgressEntry[]> {
    const { cards, deckNames } = await this.cardsFor(deckName);
    const ids = cards.map((c) => c.id);
    const reviews = await this.repo.listReviews(ids);
    const forward = await replayAll(ids, reviews, 'ar_en');
    const reverse = await replayAll(ids, reviews, 'en_ar');
    return cards.map((c) => ({
      cardId: c.id,
      arabic: c.arabic,
      english: c.english,
      deck: deckNames.get(c.deckId) ?? '',
      arabicToEnglish: progressOf(forward.get(c.id)!),
      englishToArabic: progressOf(reverse.get(c.id)!),
    }));
  }

  async logReviews(inputs: ReviewInput[]): Promise<CardState[]> {
    const ids = [...new Set(inputs.map((r) => r.cardId))];
    const known = new Set((await this.repo.getCards(ids)).map((c) => c.id));
    const missing = ids.filter((id) => !known.has(id));
    if (missing.length > 0) throw new KilmaError(`No words with ids ${missing.join(', ')}. Use list_words to find the right ids.`);

    const now = new Date().toISOString();
    const reviews: Review[] = inputs.map((r) => ({
      id: this.newId(),
      cardId: r.cardId,
      grade: r.grade,
      reviewedAt: r.reviewedAt ?? now,
      source: 'chatgpt',
      direction: r.direction ?? 'ar_en',
    }));
    await this.repo.insertReviews(reviews);
    const log = await this.repo.listReviews(ids);
    const touched = [...new Set(reviews.map((r) => `${r.cardId}|${r.direction}`))];
    const states: CardState[] = [];
    for (const key of touched) {
      const [cardId, direction] = key.split('|') as [string, Direction];
      states.push((await replayAll([cardId], log, direction)).get(cardId)!);
    }
    return states;
  }

  /** Matches an existing deck regardless of case, so "food" doesn't create a second "Food" deck. */
  private async resolveDeck(name: string): Promise<Deck> {
    const existing = (await this.repo.listDecks()).find((d) => sameName(d.name, name));
    return existing ?? this.repo.findOrCreateDeck(name);
  }

  private summarize(c: Card, deckNames: Map<string, string>): WordSummary {
    return {
      id: c.id,
      deck: deckNames.get(c.deckId) ?? '',
      arabic: c.arabic,
      translit: c.translit,
      english: c.english,
      exampleAr: c.exampleAr,
      exampleEn: c.exampleEn,
      acceptedAnswers: c.acceptedAnswers,
      memoryCue: c.memoryCue,
      hasImage: c.imageFile !== '',
      addedAt: c.createdAt,
    };
  }

  private async cardsFor(deckName?: string, search?: string): Promise<{ cards: Card[]; deckNames: Map<string, string> }> {
    const decks = await this.repo.listDecks();
    const deckNames = new Map(decks.map((d) => [d.id, d.name]));
    let deckId: string | undefined;
    if (deckName) {
      const deck = decks.find((d) => sameName(d.name, deckName));
      if (!deck) return { cards: [], deckNames };
      deckId = deck.id;
    }
    return { cards: await this.repo.listCards({ deckId, search }), deckNames };
  }
}
