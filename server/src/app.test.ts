import { Database } from "bun:sqlite";
import { describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "./app";
import { MIGRATIONS, migrate, openDb, schemaVersion } from "./db";
import { call, login, setup } from "./testkit";

describe("T1 foundation", () => {
  // AC24: health endpoint is the liveness probe for the single process.
  test("GET /health returns 200", async () => {
    const { call } = setup();
    const res = await call("GET", "/health");
    expect(res.status, `health status expected 200, got ${res.status}`).toBe(200);
  });

  // /info is public and is what clients call first to discover server capabilities.
  test("GET /info is public and reports registration enabled", async () => {
    const { call } = setup();
    const res = await call("GET", "/info");
    expect(res.status, `info status expected 200, got ${res.status}`).toBe(200);
    expect(res.body.registration_enabled, `registration_enabled expected true, got ${JSON.stringify(res.body)}`).toBe(
      true,
    );
    expect(typeof res.body.version, `version expected string, got ${typeof res.body.version}`).toBe("string");
  });

  // AC24: every request must produce exactly one JSON log line with method/path/status/ms.
  test("each request logs one JSON line", async () => {
    const lines: string[] = [];
    const { call } = setup({ log: (l) => lines.push(l) });
    const token = await login(call, "logger");
    lines.length = 0;
    await call("GET", "/health");
    await call("GET", "/does-not-exist", token);
    expect(lines.length, `expected 2 log lines, got ${lines.length}: ${lines.join("\n")}`).toBe(2);
    const first = JSON.parse(lines[0] ?? "");
    const second = JSON.parse(lines[1] ?? "");
    expect(first, `first log line mismatch: ${lines[0]}`).toMatchObject({
      method: "GET",
      path: "/api/v1/health",
      status: 200,
    });
    expect(typeof first.ms, `ms expected number, got ${typeof first.ms}`).toBe("number");
    expect(second.status, `unknown route should log 404, got ${second.status}`).toBe(404);
  });

  // Error bodies must always be {code, message} so the web client can show them uniformly.
  test("unknown route returns {code,message} 404", async () => {
    const { call } = setup();
    const res = await call("GET", "/nope", await login(call, "nobody"));
    expect(res.status, `expected 404, got ${res.status}`).toBe(404);
    expect(typeof res.body.code, `code expected number in ${JSON.stringify(res.body)}`).toBe("number");
    expect(typeof res.body.message, `message expected string in ${JSON.stringify(res.body)}`).toBe("string");
  });

  // AC25: an existing DB at an older schema version gets only the missing additive migrations; data survives.
  test("migrations upgrade an old file DB, keep data, and re-run as no-op", () => {
    const dir = mkdtempSync(join(tmpdir(), "vk-mig-"));
    try {
      const path = join(dir, "test.db");
      const v1 = [
        "CREATE TABLE things (id INTEGER PRIMARY KEY, name TEXT NOT NULL)",
        "CREATE INDEX things_name ON things(name)",
      ];
      const v2 = [...v1, "ALTER TABLE things ADD COLUMN color TEXT NOT NULL DEFAULT ''"];
      let db = new Database(path, { create: true });
      migrate(db, v1);
      db.run("INSERT INTO things (name) VALUES ('kept')");
      expect(schemaVersion(db), "version after v1").toBe(2);
      db.close();

      db = new Database(path);
      migrate(db, v2);
      expect(schemaVersion(db), "version after upgrade to v2").toBe(3);
      migrate(db, v2);
      expect(schemaVersion(db), "re-running v2 must stay at 3").toBe(3);
      const row = db.query<{ name: string; color: string }, []>("SELECT name, color FROM things").get();
      expect(row, `row should survive upgrade, got ${JSON.stringify(row)}`).toEqual({ name: "kept", color: "" });
      db.close();

      // Rollback: an older binary (knowing only v1) must still open the newer DB without error.
      db = new Database(path);
      expect(() => migrate(db, v1), "old binary must not fail on newer DB").not.toThrow();
      expect(schemaVersion(db), "old binary must not lower the version").toBe(3);
      db.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  // AC25 with the real schema: reopening the production file DB is a no-op that keeps data.
  test("real MIGRATIONS re-applied on a file DB are a no-op", () => {
    const dir = mkdtempSync(join(tmpdir(), "vk-real-"));
    try {
      const path = join(dir, "real.db");
      let db = openDb(path);
      expect(schemaVersion(db), "fresh DB version").toBe(MIGRATIONS.length);
      db.run("CREATE TABLE IF NOT EXISTS probe (v TEXT)");
      db.run("INSERT INTO probe VALUES ('x')");
      db.close();
      db = openDb(path);
      expect(schemaVersion(db), "reopened DB version").toBe(MIGRATIONS.length);
      const row = db.query<{ v: string }, []>("SELECT v FROM probe").get();
      expect(row?.v, "probe row survives reopen").toBe("x");
      db.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
  // [review-fix S5] AC25 with the real schema: a DB created by a v1 binary (users only) with data is upgraded by
  // openDb to the latest version, the existing row survives, and the upgraded DB is fully usable.
  test("a real v1 DB with data upgrades to the latest schema", async () => {
    const dir = mkdtempSync(join(tmpdir(), "vk-v1-"));
    try {
      const path = join(dir, "v1.db");
      let db = new Database(path, { create: true, strict: true });
      migrate(db, MIGRATIONS.slice(0, 1));
      expect(schemaVersion(db), "starts at schema v1").toBe(1);
      const hash = await Bun.password.hash("password-123", { algorithm: "argon2id" });
      db.run(
        "INSERT INTO users (username, email, password, created, updated) VALUES ('old', 'old@example.com', ?, 'c', 'u')",
        [hash],
      );
      db.close();

      db = openDb(path);
      expect(schemaVersion(db), "openDb upgrades to the latest version").toBe(MIGRATIONS.length);
      const row = db.query<{ username: string; created: string }, []>("SELECT username, created FROM users").get();
      expect(row, `v1 user row must survive: ${JSON.stringify(row)}`).toEqual({ username: "old", created: "c" });
      const app = createApp(db, { jwtSecret: "s", log: () => {} });
      const res = await call(app, "POST", "/login", undefined, { username: "old", password: "password-123" });
      expect(res.status, `pre-existing user logs in after upgrade, got ${res.status}`).toBe(200);
      const p = await call(app, "PUT", "/projects", res.body.token, { title: "after upgrade" });
      expect(p.status, `new tables usable after upgrade, got ${p.status} ${JSON.stringify(p.body)}`).toBe(201);
      db.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  // [review-fix S5] AC23 across connections: two processes' worth of connections on one WAL file DB.
  // bun:sqlite is synchronous and each createTask runs BEGIN IMMEDIATE ... COMMIT without yielding, so in one JS
  // thread two transactions cannot truly overlap. What we can test is two separate connections (each with its own
  // app) whose requests interleave at every await point; index uniqueness then rests on BEGIN IMMEDIATE + the
  // UNIQUE(project_id, "index") constraint rather than on shared in-process state.
  test("two connections on one file DB creating tasks alternately get unique indexes", async () => {
    const dir = mkdtempSync(join(tmpdir(), "vk-conc-"));
    try {
      const path = join(dir, "conc.db");
      const db1 = openDb(path);
      const db2 = openDb(path);
      const app1 = createApp(db1, { jwtSecret: "shared", log: () => {} });
      const app2 = createApp(db2, { jwtSecret: "shared", log: () => {} });
      const token = await login((m, p, t, b) => call(app1, m, p, t, b), "conc");
      const project = (await call(app2, "PUT", "/projects", token, { title: "P" })).body;
      const results = await Promise.all(
        Array.from({ length: 20 }, (_, i) =>
          call(i % 2 === 0 ? app1 : app2, "PUT", `/projects/${project.id}/tasks`, token, { title: `t${i}` }),
        ),
      );
      const statuses = results.map((r) => r.status);
      expect(
        statuses.every((s) => s === 201),
        `all creates should be 201: ${statuses}`,
      ).toBe(true);
      const indexes = db1
        .query<{ index: number }, [number]>('SELECT "index" FROM tasks WHERE project_id = ? ORDER BY "index"')
        .all(project.id)
        .map((r) => r.index);
      expect(indexes, `indexes seen by connection 1: ${indexes}`).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));
      const fromConn2 = db2.query<{ n: number }, []>('SELECT COUNT(DISTINCT "index") AS n FROM tasks').get()?.n;
      expect(fromConn2, "connection 2 sees the same 20 distinct indexes").toBe(20);
      db1.close();
      db2.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
