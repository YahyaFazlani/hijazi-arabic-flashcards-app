export type Grade = 'forgot' | 'got_it';
export type Source = 'app' | 'chatgpt';
/** Which side is the prompt: ar_en shows Arabic and asks for English, en_ar the reverse. Each has its own schedule. */
export type Direction = 'ar_en' | 'en_ar';
/** What a practice run asks: one direction, or both mixed together. */
export type PracticeMode = Direction | 'mixed';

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
  /** A mnemonic, related word, shared root or association, shown under the answer. Empty means none. */
  memoryCue: string;
  /** Name of the word's picture file, shown with the question. Empty means none. A file never changes: a new picture is a new name. */
  imageFile: string;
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
  direction: Direction;
}

/** Derived FSRS memory state for one card in one direction. Never synced; always recomputed from reviews. */
export interface CardState {
  cardId: string;
  direction: Direction;
  due: string | null;
  stability: number;
  stabilityFast: number;
  difficulty: number;
  reps: number;
  lapses: number;
  /** When this direction was first practised; counts towards the daily limit on new words. */
  firstReview: string | null;
  lastReview: string | null;
}

/** One thing to practise: a word asked in one direction. */
export interface StudyItem {
  card: Card;
  direction: Direction;
}
