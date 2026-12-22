/// <reference types="node" />
import type { SQLiteDatabase } from 'expo-sqlite';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';

/** The expo-sqlite calls LocalStore uses, over Node's SQLite, so tests run the real SQL. */
export function memoryDatabase(): SQLiteDatabase {
  const db = new DatabaseSync(':memory:');
  const adapter = {
    execAsync: async (sql: string) => { db.exec(sql); },
    runAsync: async (sql: string, ...params: SQLInputValue[]) => db.prepare(sql).run(...params),
    getFirstAsync: async (sql: string, ...params: SQLInputValue[]) => db.prepare(sql).get(...params) ?? null,
    getAllAsync: async (sql: string, ...params: SQLInputValue[]) => db.prepare(sql).all(...params),
    withExclusiveTransactionAsync: async (task: (txn: unknown) => Promise<void>) => {
      db.exec('BEGIN');
      try {
        await task(adapter);
        db.exec('COMMIT');
      } catch (e) {
        db.exec('ROLLBACK');
        throw e;
      }
    },
  };
  return adapter as unknown as SQLiteDatabase;
}
