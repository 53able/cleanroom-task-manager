import { Database } from "bun:sqlite";
import { describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MIGRATIONS, migrate, openDb, schemaVersion } from "./db";
import { login, setup } from "./testkit";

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
});
