import type { SupabaseClient } from '@supabase/supabase-js';
import { beforeEach, describe, expect, it } from 'vitest';
import { LocalStore } from '../src/data/localStore';
import { migrate } from '../src/data/schema';
import { SyncEngine } from '../src/sync/syncEngine';
import { memoryDatabase } from './sqliteAdapter';

type Row = Record<string, unknown>;

/** The server's tables in memory, answering the query chains the engine uses. */
class FakeServer {
  tables: Record<string, Row[]> = { decks: [], cards: [], reviews: [], deletions: [] };
  /** Reading this table fails, like a connection that drops part-way through a sync. */
  unreachable: string | null = null;
  pushed: Row[] = [];
  auth = { getSession: async () => ({ data: { session: { user: { id: 'u1' } } } }) };

  from(table: string) {
    let since = { column: '', value: '' };
    const query = {
      select: () => query,
      order: () => query,
      gte: (column: string, value: string) => { since = { column, value }; return query; },
      range: async (from: number, to: number) => {
        if (this.unreachable === table) return { data: null, error: new Error('connection dropped') };
        const rows = this.tables[table]!.filter((r) => new Date(r[since.column] as string) >= new Date(since.value));
        return { data: rows.slice(from, to + 1), error: null };
      },
      upsert: async (row: Row) => {
        if (table === 'cards') this.pushed.push(row);
        const existing = this.tables[table]!.find((r) => r.id === row.id);
        if (existing) Object.assign(existing, row);
        return { error: null };
      },
    };
    return query;
  }
}

const OLD = '2026-01-01T00:00:00.000Z';
const card = (id: string, updatedAt: string, extras: Row = {}): Row => ({
  id, deck_id: 'd1', arabic: id, arabic_key: id, translit: '', english: id, example_ar: '', example_en: '',
  accepted_answers: [id], memory_cue: '', image_file: '', source: 'chatgpt', created_at: OLD, updated_at: updatedAt, ...extras,
});

let server: FakeServer;
let store: LocalStore;
let engine: SyncEngine;
const start = async (db = memoryDatabase()) => {
  await migrate(db);
  store = new LocalStore(db, () => 'new-id');
  engine = new SyncEngine(store, server as unknown as SupabaseClient);
};

beforeEach(async () => {
  server = new FakeServer();
  server.tables.decks = [{ id: 'd1', name: 'Food', created_at: OLD, updated_at: OLD }];
  await start();
});

describe('a sync cut off part-way', () => {
  it('fetches the same words again next time', async () => {
    server.tables.cards = [card('w1', OLD, { image_file: 'a.png' }), card('w2', '2026-06-01T00:00:00.000Z')];
    server.unreachable = 'reviews';
    await expect(engine.sync()).rejects.toThrow('connection dropped');
    server.unreachable = null;
    await engine.sync();
    expect((await store.cards()).map((c) => c.id).sort()).toEqual(['w1', 'w2']);
  });
});

describe('extras ChatGPT set that this phone hasn’t seen', () => {
  const edit = { deckName: 'Food', arabic: 'w1', english: 'edited' };

  beforeEach(async () => {
    server.tables.cards = [card('w1', OLD)];
    await engine.sync();
    Object.assign(server.tables.cards[0]!, { memory_cue: 'cue', image_file: 'a.png' });
  });

  it('survive an edit to another field', async () => {
    await store.updateWord('w1', edit);
    await engine.sync();
    expect(server.tables.cards![0]).toMatchObject({ english: 'edited', memory_cue: 'cue', image_file: 'a.png' });
  });

  it('are changed one at a time', async () => {
    await store.updateWord('w1', { ...edit, memoryCue: 'mine' });
    await engine.sync();
    expect(server.tables.cards![0]).toMatchObject({ memory_cue: 'mine', image_file: 'a.png' });
  });

  it('can still be removed once this phone has seen them', async () => {
    server.tables.cards![0]!.updated_at = '2026-06-01T00:00:00.000Z';
    await engine.sync();
    await store.updateWord('w1', { ...edit, memoryCue: '', imageFile: '' });
    await engine.sync();
    expect(server.tables.cards![0]).toMatchObject({ memory_cue: '', image_file: '' });
  });
});

it('an edit waiting on an older app version doesn’t erase extras after the upgrade', async () => {
  const db = memoryDatabase();
  await migrate(db, 4);
  await db.runAsync(
    `INSERT INTO cards (id, deck_id, arabic, arabic_key, english, source, created_at, updated_at, dirty)
     VALUES ('w1', 'd1', 'w1', 'w1', 'edited', 'app', ?, ?, 1)`, OLD, OLD,
  );
  server.tables.cards = [card('w1', OLD, { memory_cue: 'cue', image_file: 'a.png' })];
  await start(db);
  await engine.sync();
  expect(await store.card('w1')).toMatchObject({ english: 'edited', memoryCue: 'cue', imageFile: 'a.png' });
});

it('a new word sends its extras', async () => {
  await store.addWord({ deckName: 'Food', arabic: 'w3', english: 'x', memoryCue: 'cue', imageFile: 'a.jpg' });
  await engine.sync();
  expect(server.pushed[0]).toMatchObject({ memory_cue: 'cue', image_file: 'a.jpg' });
});
