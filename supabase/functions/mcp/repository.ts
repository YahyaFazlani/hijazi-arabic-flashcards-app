import type { Card, Deck, Review } from '@kilma/core';
import type { DownloadedImage } from './image_download.ts';

export interface NewCard {
  deckId: string;
  arabic: string;
  arabicKey: string;
  translit: string;
  english: string;
  exampleAr: string;
  exampleEn: string;
  acceptedAnswers: string[];
  memoryCue: string;
}

/** Fields of a card that can change after it's created. */
export type CardPatch = Partial<NewCard & { imageFile: string }>;

/** Where picture files are kept. A file is saved once under a new name and never changes. */
export interface ImageStore {
  save(file: string, image: DownloadedImage): Promise<void>;
}

/** Everything the MCP use-cases need from storage, scoped to the single owner. */
export interface KilmaRepository {
  findOrCreateDeck(name: string): Promise<Deck>;
  listDecks(): Promise<Deck[]>;
  renameDeck(id: string, name: string): Promise<Deck>;
  /** Deletes the deck; its cards and their reviews go with it (FK cascade). */
  deleteDeck(id: string): Promise<void>;
  existingArabicKeys(keys: string[]): Promise<Set<string>>;
  /** The id of the card with this key, if any. */
  cardIdByArabicKey(key: string): Promise<string | null>;
  insertCards(cards: NewCard[]): Promise<Card[]>;
  getCards(ids: string[]): Promise<Card[]>;
  updateCard(id: string, patch: CardPatch): Promise<Card>;
  /** Returns the ids that existed and were deleted. */
  deleteCards(ids: string[]): Promise<string[]>;
  listCards(filter: { deckId?: string; search?: string }): Promise<Card[]>;
  listReviews(cardIds: string[]): Promise<Review[]>;
  insertReviews(reviews: Review[]): Promise<void>;
}
