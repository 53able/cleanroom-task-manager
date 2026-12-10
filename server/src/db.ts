import { Database } from "bun:sqlite";

// Additive-only migrations. Never edit or reorder an entry once committed; append new ones.
// Index i (0-based) is schema version i+1. Old binaries ignore versions they do not know (AC25).
export const MIGRATIONS: string[] = [
  // v1 (T2): users
  `CREATE TABLE users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL UNIQUE,
    email TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL DEFAULT '',
    password TEXT NOT NULL,
    created TEXT NOT NULL,
    updated TEXT NOT NULL
  )`,
];

export function schemaVersion(db: Database): number {
  db.run("CREATE TABLE IF NOT EXISTS schema_version (version INTEGER NOT NULL)");
  const row = db.query<{ version: number }, []>("SELECT version FROM schema_version LIMIT 1").get();
  return row?.version ?? 0;
}

export function migrate(db: Database, migrations: string[] = MIGRATIONS): void {
  db.transaction(() => {
    const current = schemaVersion(db);
    if (current >= migrations.length) return;
    for (const sql of migrations.slice(current)) db.run(sql);
    db.run("DELETE FROM schema_version");
    db.run("INSERT INTO schema_version (version) VALUES (?)", [migrations.length]);
  }).immediate();
}

export function openDb(path: string): Database {
  const db = new Database(path, { create: true, strict: true });
  if (path !== ":memory:") db.run("PRAGMA journal_mode = WAL");
  db.run("PRAGMA foreign_keys = ON");
  db.run("PRAGMA busy_timeout = 5000");
  migrate(db);
  return db;
}
