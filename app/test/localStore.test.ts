import type { Card } from '@kilma/core';
import type { SQLiteDatabase } from 'expo-sqlite';
import { beforeEach, describe, expect, it } from 'vitest';
import { LocalStore, type WordFields } from '../src/data/localStore';
import { migrate } from '../src/data/schema';
import { memoryDatabase } from './sqliteAdapter';

let db: SQLiteDatabase;
let store: LocalStore;
let ids = 0;
const word = (extra: Partial<WordFields> = {}): WordFields => ({ deckName: 'Food', arabic: 'جوعان', english: 'hungry', ...extra });

beforeEach(async () => {
  db = memoryDatabase();
  await migrate(db);
  store = new LocalStore(db, () => `id${++ids}`);
});

describe('upgrading a phone that already has words', () => {
  it('keeps the words, gives them empty extras, and pulls every card again', async () => {
    const old = memoryDatabase();
    await migrate(old, 4);
    await old.runAsync(
      `INSERT INTO cards (id, deck_id, arabic, arabic_key, english, source, created_at, updated_at)
       VALUES ('w1', 'd1', 'جوعان', 'جوعان', 'hungry', 'app', '2026-01-01', '2026-01-01')`,
    );
    await old.runAsync(`INSERT INTO meta (key, value) VALUES ('cursor:cards', '2026-12-01'), ('cursor:decks', '2026-12-01')`);

    await migrate(old);

    const upgraded = new LocalStore(old, () => 'x');
    expect(await upgraded.card('w1')).toMatchObject({ english: 'hungry', memoryCue: '', imageFile: '' });
    // Cues ChatGPT added before this app version sit behind the old cursor.
    expect(await upgraded.getMeta('cursor:cards')).toBeNull();
    expect(await upgraded.getMeta('cursor:decks')).toBe('2026-12-01');
  });
});

describe('memory cue', () => {
  it('is saved trimmed, and changed or removed by an edit', async () => {
    const { id } = await store.addWord(word({ memoryCue: ' Same root as جوع ' }));
    expect((await store.card(id))?.memoryCue).toBe('Same root as جوع');
    await store.updateWord(id, word({ memoryCue: 'new' }));
    expect((await store.card(id))?.memoryCue).toBe('new');
    await store.updateWord(id, word({ memoryCue: '   ' }));
    expect((await store.card(id))?.memoryCue).toBe('');
  });
});

describe('picture', () => {
  it('is saved with a new word and waits to upload', async () => {
    const { id } = await store.addWord(word({ imageFile: 'a.jpg' }));
    expect((await store.card(id))?.imageFile).toBe('a.jpg');
    expect(await store.pendingUploads()).toEqual(['a.jpg']);
    expect(await store.imageFilesInUse()).toEqual(['a.jpg']);
  });

  it('is not uploaded again when an edit leaves it unchanged', async () => {
    const { id } = await store.addWord(word({ imageFile: 'a.jpg' }));
    await store.clearUpload('a.jpg');
    await store.updateWord(id, word({ english: 'starving', imageFile: 'a.jpg' }));
    expect(await store.pendingUploads()).toEqual([]);
  });

  it('replaced before it uploaded, leaves only the new one waiting', async () => {
    const { id } = await store.addWord(word({ imageFile: 'a.jpg' }));
    await store.updateWord(id, word({ imageFile: 'b.jpg' }));
    expect(await store.pendingUploads()).toEqual(['b.jpg']);
  });

  it('removed before it uploaded, leaves nothing waiting', async () => {
    const { id } = await store.addWord(word({ imageFile: 'a.jpg' }));
    await store.updateWord(id, word({ imageFile: '' }));
    expect(await store.pendingUploads()).toEqual([]);
    expect(await store.imageFilesInUse()).toEqual([]);
  });

  it('waiting to upload counts as an unsynced change until it is sent', async () => {
    const { id, deckId } = await store.addWord(word({ imageFile: 'a.jpg' }));
    await store.markClean('cards', [id]);
    await store.markClean('decks', [deckId]);
    expect(await store.hasUnsyncedChanges()).toBe(true);
    await store.clearUpload('a.jpg');
    expect(await store.hasUnsyncedChanges()).toBe(false);
  });

  it('is forgotten on sign-out', async () => {
    await store.addWord(word({ imageFile: 'a.jpg' }));
    await store.wipe();
    expect(await store.pendingUploads()).toEqual([]);
  });
});

describe('words from the server', () => {
  it('bring their cue and picture, with nothing to upload', async () => {
    const remote: Card & { arabicKey: string } = {
      id: 'w1', deckId: 'd1', arabic: 'جوعان', arabicKey: 'جوعان', translit: '', english: 'hungry', exampleAr: '', exampleEn: '',
      acceptedAnswers: [], memoryCue: 'cue', imageFile: 'a.png', source: 'chatgpt', createdAt: '2026-01-01', updatedAt: '2026-01-01',
    };
    await store.upsertRemote([], [remote], []);
    expect(await store.card('w1')).toMatchObject({ memoryCue: 'cue', imageFile: 'a.png' });
    await store.upsertRemote([], [{ ...remote, memoryCue: 'new', imageFile: 'b.png' }], []);
    expect(await store.card('w1')).toMatchObject({ memoryCue: 'new', imageFile: 'b.png' });
    expect(await store.pendingUploads()).toEqual([]);
  });
});
