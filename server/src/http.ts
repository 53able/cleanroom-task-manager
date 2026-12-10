import type { Context } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";

// Error codes are our own (the public docs do not list them). Keep this table in sync with HANDOFF-server.md.
export const ErrorCode = {
  invalidData: 2002,
  bodyTooLarge: 413,
  unauthorized: 11,
  forbidden: 3,
  routeNotFound: 404,
  internal: 500,
  usernameExists: 1001,
  emailExists: 1002,
  wrongCredentials: 1011,
  projectNotFound: 3001,
  viewNotFound: 3011,
  taskNotFound: 4002,
  labelNotFound: 6001,
  labelAlreadyOnTask: 8001,
  labelNotOnTask: 8002,
  bucketNotFound: 10001,
  lastBucket: 10005,
} as const;

export class ApiError extends Error {
  constructor(
    readonly status: ContentfulStatusCode,
    readonly code: number,
    message: string,
  ) {
    super(message);
  }
}

export const badRequest = (message: string, code: number = ErrorCode.invalidData) => new ApiError(400, code, message);
export const forbidden = () => new ApiError(403, ErrorCode.forbidden, "Forbidden.");
export const notFound = (code: number, what: string) => new ApiError(404, code, `${what} does not exist.`);

export const ZERO_DATE = "0001-01-01T00:00:00Z";

/** Current time as RFC3339 UTC without milliseconds. */
export function now(): string {
  return new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
}

/** Normalize client input to stored RFC3339 UTC; null/""/zero → ZERO_DATE. Throws 400 on garbage. */
export function parseDate(value: unknown, field: string): string {
  if (value === null || value === undefined || value === "" || value === ZERO_DATE) return ZERO_DATE;
  if (typeof value !== "string") throw badRequest(`${field} must be an RFC3339 date string.`);
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) throw badRequest(`${field} must be an RFC3339 date string.`);
  if (d.getUTCFullYear() <= 1) return ZERO_DATE;
  return d.toISOString().replace(/\.\d{3}Z$/, "Z");
}

export type Page = { page: number; perPage: number; limit: number; offset: number };

export function parsePage(c: Context): Page {
  const page = Math.max(1, Number.parseInt(c.req.query("page") ?? "1", 10) || 1);
  const raw = Number.parseInt(c.req.query("per_page") ?? "50", 10) || 50;
  const perPage = Math.min(250, Math.max(1, raw));
  const offset = (page - 1) * perPage;
  // SQLite OFFSET is a 64-bit int; reject anything outside JS safe integers instead of failing with 500.
  if (!Number.isSafeInteger(offset)) throw badRequest("page is too large.");
  return { page, perPage, limit: perPage, offset };
}

export function setPageHeaders(c: Context, page: Page, total: number, count: number): void {
  c.header("x-pagination-total-pages", String(Math.ceil(total / page.perPage)));
  c.header("x-pagination-result-count", String(count));
}

/** Parse a JSON object body; anything else is 400. */
export async function readBody(c: Context): Promise<Record<string, unknown>> {
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    throw badRequest("Request body must be valid JSON.");
  }
  if (typeof body !== "object" || body === null || Array.isArray(body))
    throw badRequest("Request body must be an object.");
  return body as Record<string, unknown>;
}

/** Parse a positive integer path param; non-numeric → 404 with the given code. */
export function idParam(c: Context, name: string, code: number, what: string): number {
  const raw = c.req.param(name) ?? "";
  const n = Number(raw);
  if (!/^\d+$/.test(raw) || !Number.isSafeInteger(n) || n <= 0) throw notFound(code, what);
  return n;
}

export const deleted = { message: "Successfully deleted." };

// Field validators for request bodies. Each returns undefined when the key is absent.
export function optString(body: Record<string, unknown>, key: string, max = 250): string | undefined {
  const v = body[key];
  if (v === undefined || v === null) return undefined;
  if (typeof v !== "string") throw badRequest(`${key} must be a string.`);
  if (v.length > max) throw badRequest(`${key} must be at most ${max} characters.`);
  return v;
}

export function optInt(body: Record<string, unknown>, key: string, min: number, max: number): number | undefined {
  const v = body[key];
  if (v === undefined || v === null) return undefined;
  if (typeof v !== "number" || !Number.isInteger(v) || v < min || v > max)
    throw badRequest(`${key} must be an integer between ${min} and ${max}.`);
  return v;
}

export function optNumber(body: Record<string, unknown>, key: string, min: number, max: number): number | undefined {
  const v = body[key];
  if (v === undefined || v === null) return undefined;
  if (typeof v !== "number" || !Number.isFinite(v) || v < min || v > max)
    throw badRequest(`${key} must be a number between ${min} and ${max}.`);
  return v;
}

export function optBool(body: Record<string, unknown>, key: string): boolean | undefined {
  const v = body[key];
  if (v === undefined || v === null) return undefined;
  if (typeof v !== "boolean") throw badRequest(`${key} must be a boolean.`);
  return v;
}

export function requireTitle(v: string | undefined): string {
  const t = v?.trim() ?? "";
  if (!t) throw badRequest("title must not be empty.");
  return t;
}
