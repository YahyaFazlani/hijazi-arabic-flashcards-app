import type { Card, Deck, Review } from '@kilma/core';

export interface NewCard {
  deckId: string;
  arabic: string;
  arabicKey: string;
  translit: string;
  english: string;
  exampleAr: string;
  exampleEn: string;
  acceptedAnswers: string[];
}

/** Everything the MCP use-cases need from storage, scoped to the single owner. */
export interface KilmaRepository {
  findOrCreateDeck(name: string): Promise<Deck>;
  listDecks(): Promise<Deck[]>;
  existingArabicKeys(keys: string[]): Promise<Set<string>>;
  insertCards(cards: NewCard[]): Promise<Card[]>;
  listCards(filter: { deckId?: string; search?: string }): Promise<Card[]>;
  listReviews(cardIds: string[]): Promise<Review[]>;
  insertReviews(reviews: Review[]): Promise<void>;
}
