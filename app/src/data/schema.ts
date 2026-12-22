import type { SQLiteDatabase } from 'expo-sqlite';

/** Ordered migrations; index + 1 is the PRAGMA user_version after it runs. */
const MIGRATIONS: string[] = [
  `
  CREATE TABLE decks (
    id TEXT PRIMARY KEY NOT NULL,
    name TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    dirty INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE cards (
    id TEXT PRIMARY KEY NOT NULL,
    deck_id TEXT NOT NULL,
    arabic TEXT NOT NULL,
    arabic_key TEXT NOT NULL,
    translit TEXT NOT NULL DEFAULT '',
    english TEXT NOT NULL,
    example_ar TEXT NOT NULL DEFAULT '',
    example_en TEXT NOT NULL DEFAULT '',
    accepted_answers TEXT NOT NULL DEFAULT '[]',
    source TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    dirty INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX cards_deck_idx ON cards (deck_id);
  CREATE UNIQUE INDEX cards_key_idx ON cards (arabic_key);
  CREATE TABLE reviews (
    id TEXT PRIMARY KEY NOT NULL,
    card_id TEXT NOT NULL,
    grade TEXT NOT NULL,
    reviewed_at TEXT NOT NULL,
    source TEXT NOT NULL,
    dirty INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX reviews_card_idx ON reviews (card_id);
  CREATE TABLE card_state (
    card_id TEXT PRIMARY KEY NOT NULL,
    due TEXT,
    stability REAL NOT NULL,
    stability_fast REAL NOT NULL,
    difficulty REAL NOT NULL,
    reps INTEGER NOT NULL,
    lapses INTEGER NOT NULL,
    last_review TEXT
  );
  CREATE TABLE meta (key TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL);
  `,
  // Deletes made on the phone wait here until sync removes them on the server too.
  `
  CREATE TABLE pending_deletes (
    table_name TEXT NOT NULL,
    row_id TEXT NOT NULL,
    PRIMARY KEY (table_name, row_id)
  );
  `,
  // Each word is practised both ways with its own schedule. Old reviews were all Arabic → English.
  // card_state is a cache of replayed reviews, so it is rebuilt empty and refilled by LocalStore.refreshStaleStates().
  `
  ALTER TABLE reviews ADD COLUMN direction TEXT NOT NULL DEFAULT 'ar_en';
  DROP TABLE card_state;
  CREATE TABLE card_state (
    card_id TEXT NOT NULL,
    direction TEXT NOT NULL,
    due TEXT,
    stability REAL NOT NULL,
    stability_fast REAL NOT NULL,
    difficulty REAL NOT NULL,
    reps INTEGER NOT NULL,
    lapses INTEGER NOT NULL,
    last_review TEXT,
    PRIMARY KEY (card_id, direction)
  );
  INSERT OR REPLACE INTO meta (key, value) VALUES ('states_stale', '1');
  `,
  // Daily limits need to know when a word was first practised, and due dates now rest a recalled word for a day.
  // Both come from replaying reviews, so the cache is emptied and refilled as above.
  `
  DELETE FROM card_state;
  ALTER TABLE card_state ADD COLUMN first_review TEXT;
  INSERT OR REPLACE INTO meta (key, value) VALUES ('states_stale', '1');
  `,
  // Memory cues and pictures. Pictures added on the phone wait in image_uploads until sync sends the file.
  // cue_dirty and image_dirty mark extras changed on this phone. Only those are uploaded with an edited word, so
  // editing a word whose extras this phone hasn't seen yet can't erase them.
  // Every card is pulled again: extras ChatGPT set before this version sit behind the saved cursor.
  `
  ALTER TABLE cards ADD COLUMN memory_cue TEXT NOT NULL DEFAULT '';
  ALTER TABLE cards ADD COLUMN image_file TEXT NOT NULL DEFAULT '';
  ALTER TABLE cards ADD COLUMN cue_dirty INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE cards ADD COLUMN image_dirty INTEGER NOT NULL DEFAULT 0;
  CREATE TABLE image_uploads (file TEXT PRIMARY KEY NOT NULL);
  DELETE FROM meta WHERE key = 'cursor:cards';
  `,
];

/** Brings the database up to `target`, the newest version unless a test asks for an older one. */
export async function migrate(db: SQLiteDatabase, target: number = MIGRATIONS.length): Promise<void> {
  await db.execAsync('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = OFF;');
  const row = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
  const current = row?.user_version ?? 0;
  for (let v = current; v < target; v++) {
    await db.withExclusiveTransactionAsync(async (txn) => {
      await txn.execAsync(MIGRATIONS[v]!);
      await txn.execAsync(`PRAGMA user_version = ${v + 1}`);
    });
  }
}
