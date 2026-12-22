import type { Card, Deck, Review } from '@kilma/core';
import type { CardPatch, KilmaRepository, NewCard } from './repository.ts';

/** The database in memory, for tests. */
export class MemoryRepo implements KilmaRepository {
  decks: Deck[] = [];
  cards: Card[] = [];
  reviews: Review[] = [];
  private n = 0;
  id = () => `00000000-0000-4000-8000-${String(++this.n).padStart(12, '0')}`;

  findOrCreateDeck(name: string) {
    let deck = this.decks.find((d) => d.name === name);
    if (!deck) {
      deck = { id: this.id(), name, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
      this.decks.push(deck);
    }
    return Promise.resolve(deck);
  }
  listDecks() { return Promise.resolve(this.decks); }
  renameDeck(id: string, name: string) {
    const deck = this.decks.find((d) => d.id === id)!;
    deck.name = name.trim();
    return Promise.resolve(deck);
  }
  deleteDeck(id: string) {
    this.decks = this.decks.filter((d) => d.id !== id);
    const gone = this.cards.filter((c) => c.deckId === id).map((c) => c.id);
    this.removeCards(gone);
    return Promise.resolve();
  }
  private keys = new Map<string, string>();
  existingArabicKeys(keys: string[]) {
    return Promise.resolve(new Set(keys.filter((k) => [...this.keys.values()].includes(k))));
  }
  cardIdByArabicKey(key: string) {
    return Promise.resolve([...this.keys.entries()].find(([, k]) => k === key)?.[0] ?? null);
  }
  insertCards(cards: NewCard[]) {
    const made = cards.map((c): Card => {
      const id = this.id();
      this.keys.set(id, c.arabicKey);
      const { arabicKey: _key, ...fields } = c;
      return { ...fields, id, imageFile: '', source: 'chatgpt', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
    });
    this.cards.push(...made);
    return Promise.resolve(made);
  }
  getCards(ids: string[]) { return Promise.resolve(this.cards.filter((c) => ids.includes(c.id))); }
  updateCard(id: string, patch: CardPatch) {
    const card = this.cards.find((c) => c.id === id)!;
    const { arabicKey: key, ...fields } = patch;
    if (key) this.keys.set(id, key);
    Object.assign(card, fields);
    return Promise.resolve(card);
  }
  deleteCards(ids: string[]) {
    const existing = this.cards.filter((c) => ids.includes(c.id)).map((c) => c.id);
    this.removeCards(existing);
    return Promise.resolve(existing);
  }
  private removeCards(ids: string[]) {
    this.cards = this.cards.filter((c) => !ids.includes(c.id));
    this.reviews = this.reviews.filter((r) => !ids.includes(r.cardId));
    for (const id of ids) this.keys.delete(id);
  }
  listCards(f: { deckId?: string; search?: string }) {
    return Promise.resolve(this.cards.filter((c) =>
      (!f.deckId || c.deckId === f.deckId) && (!f.search || c.english.includes(f.search) || c.arabic.includes(f.search))));
  }
  listReviews(ids: string[]) { return Promise.resolve(this.reviews.filter((r) => ids.includes(r.cardId))); }
  insertReviews(r: Review[]) { this.reviews.push(...r); return Promise.resolve(); }
}
