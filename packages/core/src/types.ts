export type Grade = 'forgot' | 'got_it';
export type Source = 'app' | 'chatgpt';

export interface Deck {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
}

export interface Card {
  id: string;
  deckId: string;
  arabic: string;
  translit: string;
  english: string;
  exampleAr: string;
  exampleEn: string;
  acceptedAnswers: string[];
  source: Source;
  createdAt: string;
  updatedAt: string;
}

export interface Review {
  id: string;
  cardId: string;
  grade: Grade;
  reviewedAt: string;
  source: Source;
}

/** Derived FSRS memory state for one card. Never synced; always recomputed from reviews. */
export interface CardState {
  cardId: string;
  due: string | null;
  stability: number;
  stabilityFast: number;
  difficulty: number;
  reps: number;
  lapses: number;
  lastReview: string | null;
}
