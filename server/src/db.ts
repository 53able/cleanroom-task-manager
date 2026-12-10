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
  // v2 (T3): projects, views, kanban buckets. Children cascade on project delete.
  `CREATE TABLE projects (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    identifier TEXT NOT NULL DEFAULT '',
    hex_color TEXT NOT NULL DEFAULT '',
    is_archived INTEGER NOT NULL DEFAULT 0,
    parent_project_id INTEGER NOT NULL DEFAULT 0,
    position REAL NOT NULL DEFAULT 0,
    owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created TEXT NOT NULL,
    updated TEXT NOT NULL
  )`,
  "CREATE INDEX projects_owner ON projects(owner_id)",
  `CREATE TABLE project_views (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    view_kind TEXT NOT NULL,
    position REAL NOT NULL DEFAULT 0,
    bucket_configuration_mode TEXT NOT NULL DEFAULT 'none',
    default_bucket_id INTEGER NOT NULL DEFAULT 0,
    done_bucket_id INTEGER NOT NULL DEFAULT 0,
    created TEXT NOT NULL,
    updated TEXT NOT NULL
  )`,
  "CREATE INDEX project_views_project ON project_views(project_id)",
  `CREATE TABLE buckets (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    project_view_id INTEGER NOT NULL REFERENCES project_views(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    position REAL NOT NULL DEFAULT 0,
    "limit" INTEGER NOT NULL DEFAULT 0,
    created_by INTEGER NOT NULL REFERENCES users(id),
    created TEXT NOT NULL,
    updated TEXT NOT NULL
  )`,
  "CREATE INDEX buckets_view ON buckets(project_view_id)",
  // v3 (T4): tasks. bucket_id is the task's bucket in its project's kanban view.
  `CREATE TABLE tasks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    done INTEGER NOT NULL DEFAULT 0,
    done_at TEXT NOT NULL DEFAULT '0001-01-01T00:00:00Z',
    due_date TEXT NOT NULL DEFAULT '0001-01-01T00:00:00Z',
    start_date TEXT NOT NULL DEFAULT '0001-01-01T00:00:00Z',
    end_date TEXT NOT NULL DEFAULT '0001-01-01T00:00:00Z',
    priority INTEGER NOT NULL DEFAULT 0,
    percent_done REAL NOT NULL DEFAULT 0,
    hex_color TEXT NOT NULL DEFAULT '',
    project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    "index" INTEGER NOT NULL,
    bucket_id INTEGER NOT NULL DEFAULT 0,
    position REAL NOT NULL DEFAULT 0,
    created_by INTEGER NOT NULL REFERENCES users(id),
    created TEXT NOT NULL,
    updated TEXT NOT NULL,
    UNIQUE (project_id, "index")
  )`,
  "CREATE INDEX tasks_bucket ON tasks(bucket_id)",
  // v4 (T6): labels and the task↔label join.
  `CREATE TABLE labels (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    hex_color TEXT NOT NULL DEFAULT '',
    created_by INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created TEXT NOT NULL,
    updated TEXT NOT NULL
  )`,
  "CREATE INDEX labels_owner ON labels(created_by)",
  `CREATE TABLE label_tasks (
    task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    label_id INTEGER NOT NULL REFERENCES labels(id) ON DELETE CASCADE,
    created TEXT NOT NULL,
    PRIMARY KEY (task_id, label_id)
  )`,
  "CREATE INDEX label_tasks_label ON label_tasks(label_id)",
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
