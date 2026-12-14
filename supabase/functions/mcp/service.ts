import { arabicKey, replayAll, type Card, type CardState, type Grade, type Review } from '@kilma/core';
import type { KilmaRepository } from './repository.ts';

export interface WordInput {
  arabic: string;
  translit?: string;
  english: string;
  exampleAr?: string;
  exampleEn?: string;
  acceptedAnswers?: string[];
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
  addedAt: string;
}

export interface ProgressEntry extends CardState {
  arabic: string;
  english: string;
  deck: string;
}

export interface ReviewInput {
  cardId: string;
  grade: Grade;
  reviewedAt?: string;
}

/** The four MCP use-cases. Pure orchestration over a repository so it is testable in memory. */
export class KilmaService {
  constructor(private readonly repo: KilmaRepository, private readonly newId: () => string = () => crypto.randomUUID()) {}

  async addWords(deckName: string, words: WordInput[]): Promise<AddWordsResult> {
    const deck = await this.repo.findOrCreateDeck(deckName);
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
      const english = w.english.trim();
      const accepted = [...new Set([english, ...(w.acceptedAnswers ?? []).map((a) => a.trim())].filter(Boolean))];
      return [{
        deckId: deck.id,
        arabic: w.arabic.trim(),
        arabicKey: key,
        translit: w.translit?.trim() ?? '',
        english,
        exampleAr: w.exampleAr?.trim() ?? '',
        exampleEn: w.exampleEn?.trim() ?? '',
        acceptedAnswers: accepted,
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
    return cards.map((c) => ({
      id: c.id,
      deck: deckNames.get(c.deckId) ?? '',
      arabic: c.arabic,
      translit: c.translit,
      english: c.english,
      addedAt: c.createdAt,
    }));
  }

  async getProgress(deckName?: string): Promise<ProgressEntry[]> {
    const { cards, deckNames } = await this.cardsFor(deckName);
    const ids = cards.map((c) => c.id);
    const states = await replayAll(ids, await this.repo.listReviews(ids));
    return cards.map((c) => ({
      ...states.get(c.id)!,
      arabic: c.arabic,
      english: c.english,
      deck: deckNames.get(c.deckId) ?? '',
    }));
  }

  async logReviews(inputs: ReviewInput[]): Promise<CardState[]> {
    const now = new Date().toISOString();
    const reviews: Review[] = inputs.map((r) => ({
      id: this.newId(),
      cardId: r.cardId,
      grade: r.grade,
      reviewedAt: r.reviewedAt ?? now,
      source: 'chatgpt',
    }));
    await this.repo.insertReviews(reviews);
    const ids = [...new Set(inputs.map((r) => r.cardId))];
    const states = await replayAll(ids, await this.repo.listReviews(ids));
    return ids.map((id) => states.get(id)!);
  }

  private async cardsFor(deckName?: string, search?: string): Promise<{ cards: Card[]; deckNames: Map<string, string> }> {
    const decks = await this.repo.listDecks();
    const deckNames = new Map(decks.map((d) => [d.id, d.name]));
    let deckId: string | undefined;
    if (deckName) {
      const deck = decks.find((d) => d.name.toLowerCase() === deckName.trim().toLowerCase());
      if (!deck) return { cards: [], deckNames };
      deckId = deck.id;
    }
    return { cards: await this.repo.listCards({ deckId, search }), deckNames };
  }
}
