import type { Database } from "bun:sqlite";
import type { MiddlewareHandler } from "hono";
import { sign, verify } from "hono/jwt";
import type { AppEnv } from "./app";
import { ApiError, ErrorCode } from "./http";
import { getUser } from "./repo/users";

const TOKEN_TTL_SECONDS = 72 * 60 * 60;

export function issueToken(secret: string, user: { id: number; username: string }): Promise<string> {
  const iat = Math.floor(Date.now() / 1000);
  return sign({ type: 1, id: user.id, username: user.username, iat, exp: iat + TOKEN_TTL_SECONDS }, secret, "HS256");
}

const unauthorized = () => new ApiError(401, ErrorCode.unauthorized, "Missing, invalid or expired token.");

/** Requires `Authorization: Bearer <JWT>`; sets c.var.userId. Paths in `publicPaths` skip the check. */
export function requireAuth(db: Database, secret: string, publicPaths: Set<string>): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    if (publicPaths.has(c.req.path)) return next();
    const header = c.req.header("Authorization") ?? "";
    const match = /^Bearer\s+(.+)$/i.exec(header);
    if (!match?.[1]) throw unauthorized();
    let id: unknown;
    try {
      const payload = await verify(match[1], secret, "HS256");
      id = payload.id;
    } catch {
      throw unauthorized();
    }
    if (typeof id !== "number" || !getUser(db, id)) throw unauthorized();
    c.set("userId", id);
    return next();
  };
}
