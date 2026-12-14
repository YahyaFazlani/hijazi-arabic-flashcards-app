import { assertEquals } from 'jsr:@std/assert@1';
import type { Card, Deck, Review } from '@kilma/core';
import type { KilmaRepository, NewCard } from './repository.ts';
import { KilmaService } from './service.ts';
import { tokenMatches } from './auth.ts';

class MemoryRepo implements KilmaRepository {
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
  private keys = new Map<string, string>();
  existingArabicKeys(keys: string[]) {
    return Promise.resolve(new Set(keys.filter((k) => [...this.keys.values()].includes(k))));
  }
  insertCards(cards: NewCard[]) {
    const made = cards.map((c): Card => {
      const id = this.id();
      this.keys.set(id, c.arabicKey);
      return { ...c, id, source: 'chatgpt', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
    });
    this.cards.push(...made);
    return Promise.resolve(made);
  }
  listCards(f: { deckId?: string; search?: string }) {
    return Promise.resolve(this.cards.filter((c) =>
      (!f.deckId || c.deckId === f.deckId) && (!f.search || c.english.includes(f.search) || c.arabic.includes(f.search))));
  }
  listReviews(ids: string[]) { return Promise.resolve(this.reviews.filter((r) => ids.includes(r.cardId))); }
  insertReviews(r: Review[]) { this.reviews.push(...r); return Promise.resolve(); }
}

Deno.test('add_words creates the deck, keeps english as an accepted answer and skips duplicates', async () => {
  const repo = new MemoryRepo();
  const svc = new KilmaService(repo, repo.id);
  const first = await svc.addWords('Feelings', [
    { arabic: 'انحرجت', english: 'I got embarrassed', acceptedAnswers: ['embarrassed'] },
    { arabic: 'انحرجت', english: 'dup in same batch' },
  ]);
  assertEquals(first.created.length, 1);
  assertEquals(first.skippedDuplicates, ['انحرجت']);
  assertEquals(repo.cards[0]!.acceptedAnswers, ['I got embarrassed', 'embarrassed']);

  const again = await svc.addWords('Feelings', [{ arabic: 'اِنحرجت', english: 'x' }]);
  assertEquals(again.created.length, 0);
  assertEquals(repo.decks.length, 1);
});

Deno.test('list_words filters by deck name case-insensitively', async () => {
  const repo = new MemoryRepo();
  const svc = new KilmaService(repo, repo.id);
  await svc.addWords('Feelings', [{ arabic: 'ارتحت', english: 'I felt relieved' }]);
  await svc.addWords('Food', [{ arabic: 'جوعان', english: 'hungry' }]);
  const words = await svc.listWords('feelings');
  assertEquals(words.map((w) => w.deck), ['Feelings']);
  assertEquals(await svc.listWords('Nope'), []);
});

Deno.test('log_reviews records chatgpt reviews and returns replayed state', async () => {
  const repo = new MemoryRepo();
  const svc = new KilmaService(repo, repo.id);
  const { created } = await svc.addWords('Feelings', [{ arabic: 'ارتحت', english: 'I felt relieved' }]);
  const id = created[0]!.id;
  const [state] = await svc.logReviews([
    { cardId: id, grade: 'got_it', reviewedAt: '2026-01-01T00:00:00.000Z' },
    { cardId: id, grade: 'forgot', reviewedAt: '2026-01-06T00:00:00.000Z' },
  ]);
  assertEquals(state!.reps, 2);
  assertEquals(state!.lapses, 1);
  assertEquals(repo.reviews.every((r) => r.source === 'chatgpt'), true);
  const [progress] = await svc.getProgress();
  assertEquals(progress!.lapses, 1);
});

Deno.test('token check rejects missing, short and wrong tokens', () => {
  const secret = 'a'.repeat(40);
  assertEquals(tokenMatches(secret, secret), true);
  assertEquals(tokenMatches('a'.repeat(39), secret), false);
  assertEquals(tokenMatches(undefined, secret), false);
  assertEquals(tokenMatches('short', 'short'), false);
});
