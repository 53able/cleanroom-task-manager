// Shared helpers for integration tests: real createApp + in-memory SQLite, no mocks.
import type { Database } from "bun:sqlite";
import { createApp } from "./app";
import { openDb } from "./db";

export type Res = { status: number; body: unknown; headers: Headers };
// biome-ignore lint/suspicious/noExplicitAny: tests inspect arbitrary JSON shapes
export type Json = any;

export function setup(opts: { log?: (line: string) => void } = {}) {
  const db = openDb(":memory:");
  const app = createApp(db, { jwtSecret: "test-secret", log: opts.log ?? (() => {}) });
  return {
    db,
    app,
    call: (method: string, path: string, token?: string, body?: unknown) => call(app, method, path, token, body),
  };
}

export async function call(
  app: { request: (input: string, init?: RequestInit) => Response | Promise<Response> },
  method: string,
  path: string,
  token?: string,
  body?: unknown,
): Promise<Res & { body: Json }> {
  const headers: Record<string, string> = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const res = await app.request(`/api/v1${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
  });
  const text = await res.text();
  let parsed: unknown = text;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    // keep raw text
  }
  return { status: res.status, body: parsed, headers: res.headers };
}

export type Db = Database;

type Caller = (method: string, path: string, token?: string, body?: unknown) => Promise<Res & { body: Json }>;

/** Registers `name` and returns a bearer token for it. */
export async function login(c: Caller, name: string): Promise<string> {
  const password = "password-123";
  await c("POST", "/register", undefined, { username: name, email: `${name}@example.com`, password });
  const res = await c("POST", "/login", undefined, { username: name, password });
  if (res.status !== 200) throw new Error(`login failed for ${name}: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body.token;
}
