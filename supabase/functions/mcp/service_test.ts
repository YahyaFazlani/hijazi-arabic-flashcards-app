import { assertEquals, assertRejects } from 'jsr:@std/assert@1';
import type { Card, Deck, Review } from '@kilma/core';
import type { CardPatch, KilmaRepository, NewCard } from './repository.ts';
import { KilmaError, KilmaService } from './service.ts';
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
      return { ...fields, id, source: 'chatgpt', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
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
  assertEquals(progress!.arabicToEnglish.lapses, 1);
  assertEquals(progress!.englishToArabic.reps, 0);
});

Deno.test('add_words reuses a deck whatever the case of its name', async () => {
  const repo = new MemoryRepo();
  const svc = new KilmaService(repo, repo.id);
  await svc.addWords('Food', [{ arabic: 'جوعان', english: 'hungry' }]);
  await svc.addWords('food', [{ arabic: 'شبعان', english: 'full' }]);
  assertEquals(repo.decks.map((d) => d.name), ['Food']);
});

Deno.test('update_word edits fields, moves decks, keeps english accepted and rejects duplicates', async () => {
  const repo = new MemoryRepo();
  const svc = new KilmaService(repo, repo.id);
  const { created } = await svc.addWords('Feelings', [
    { arabic: 'ارتحت', english: 'I felt relieved', acceptedAnswers: ['relieved'] },
    { arabic: 'زعلان', english: 'upset' },
  ]);
  const id = created[0]!.id;

  const moved = await svc.updateWord({ cardId: id, english: 'relieved', translit: 'irtaḥt', deck: 'Daily' });
  assertEquals(moved.deck, 'Daily');
  assertEquals(moved.translit, 'irtaḥt');
  assertEquals(moved.acceptedAnswers, ['relieved']);

  const answers = await svc.updateWord({ cardId: id, acceptedAnswers: ['at ease'] });
  assertEquals(answers.acceptedAnswers, ['relieved', 'at ease']);

  await assertRejects(() => svc.updateWord({ cardId: id, arabic: 'زَعلان' }), KilmaError);
  await assertRejects(() => svc.updateWord({ cardId: repo.id(), english: 'x' }), KilmaError);
  const renamed = await svc.updateWord({ cardId: id, arabic: 'ارتحتت' });
  assertEquals(renamed.arabic, 'ارتحتت');
  assertEquals((await svc.addWords('Daily', [{ arabic: 'ارتحت', english: 'again' }])).created.length, 1);
});

Deno.test('delete_words reports what was deleted and what was not found', async () => {
  const repo = new MemoryRepo();
  const svc = new KilmaService(repo, repo.id);
  const { created } = await svc.addWords('Food', [{ arabic: 'جوعان', english: 'hungry' }]);
  await svc.logReviews([{ cardId: created[0]!.id, grade: 'got_it' }]);
  const missing = repo.id();
  const result = await svc.deleteWords([created[0]!.id, missing]);
  assertEquals(result, { deleted: [created[0]!.id], notFound: [missing] });
  assertEquals(repo.reviews.length, 0);
  assertEquals((await svc.addWords('Food', [{ arabic: 'جوعان', english: 'hungry' }])).created.length, 1);
});

Deno.test('rename_deck and delete_deck', async () => {
  const repo = new MemoryRepo();
  const svc = new KilmaService(repo, repo.id);
  await svc.addWords('Food', [{ arabic: 'جوعان', english: 'hungry' }, { arabic: 'شبعان', english: 'full' }]);
  await svc.addWords('Feelings', [{ arabic: 'زعلان', english: 'upset' }]);

  await assertRejects(() => svc.renameDeck('food', 'feelings'), KilmaError);
  await assertRejects(() => svc.renameDeck('Nope', 'X'), KilmaError);
  assertEquals(await svc.renameDeck('food', 'Food and ordering'), { deck: 'Food and ordering' });

  assertEquals(await svc.deleteDeck('food and ordering'), { deck: 'Food and ordering', wordsDeleted: 2 });
  assertEquals((await svc.listWords()).map((w) => w.arabic), ['زعلان']);
  await assertRejects(() => svc.deleteDeck('Food and ordering'), KilmaError);
});

Deno.test('list_decks counts words and due words', async () => {
  const repo = new MemoryRepo();
  const svc = new KilmaService(repo, repo.id);
  const { created } = await svc.addWords('Food', [{ arabic: 'جوعان', english: 'hungry' }, { arabic: 'شبعان', english: 'full' }]);
  await svc.logReviews([{ cardId: created[0]!.id, grade: 'got_it', reviewedAt: '2026-01-01T00:00:00.000Z' }]);
  assertEquals(await svc.listDecks(new Date('2026-01-01T00:01:00.000Z')), [
    { name: 'Food', words: 2, arabicToEnglish: { review: 0, new: 1 }, englishToArabic: { review: 0, new: 2 } },
  ]);
});

Deno.test('list_decks counts a missed word as due straight away', async () => {
  const repo = new MemoryRepo();
  const svc = new KilmaService(repo, repo.id);
  const { created } = await svc.addWords('Food', [{ arabic: 'جوعان', english: 'hungry' }]);
  await svc.logReviews([{ cardId: created[0]!.id, grade: 'forgot', reviewedAt: '2026-01-01T00:00:00.000Z' }]);
  const [deck] = await svc.listDecks(new Date('2026-01-01T00:01:00.000Z'));
  assertEquals(deck!.arabicToEnglish, { review: 1, new: 0 });
});

Deno.test('log_reviews keeps English → Arabic on its own schedule', async () => {
  const repo = new MemoryRepo();
  const svc = new KilmaService(repo, repo.id);
  const { created } = await svc.addWords('Food', [{ arabic: 'جوعان', english: 'hungry' }]);
  const id = created[0]!.id;
  const [state] = await svc.logReviews([{ cardId: id, grade: 'forgot', direction: 'en_ar' }]);
  assertEquals(state!.direction, 'en_ar');
  assertEquals(repo.reviews[0]!.direction, 'en_ar');
  const [progress] = await svc.getProgress();
  assertEquals(progress!.englishToArabic.reps, 1);
  assertEquals(progress!.arabicToEnglish.reps, 0);
});

Deno.test('log_reviews rejects unknown card ids', async () => {
  const repo = new MemoryRepo();
  const svc = new KilmaService(repo, repo.id);
  await assertRejects(() => svc.logReviews([{ cardId: repo.id(), grade: 'got_it' }]), KilmaError);
});

Deno.test('token check rejects missing, short and wrong tokens', () => {
  const secret = 'a'.repeat(40);
  assertEquals(tokenMatches(secret, secret), true);
  assertEquals(tokenMatches('a'.repeat(39), secret), false);
  assertEquals(tokenMatches(undefined, secret), false);
  assertEquals(tokenMatches('short', 'short'), false);
});
