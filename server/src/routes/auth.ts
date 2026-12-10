import type { Database } from "bun:sqlite";
import { Hono } from "hono";
import type { AppEnv } from "../app";
import { issueToken } from "../auth";
import { ApiError, badRequest, ErrorCode, readBody } from "../http";
import { createUser, getUser, MAX_PASSWORD_LENGTH, verifyCredentials } from "../repo/users";

const USERNAME_RE = /^[A-Za-z0-9_.-]{3,250}$/;

export function authRoutes(db: Database, secret: string) {
  const r = new Hono<AppEnv>();

  r.post("/register", async (c) => {
    const body = await readBody(c);
    const { username, email, password } = body;
    if (typeof username !== "string" || !USERNAME_RE.test(username))
      throw badRequest("username must be 3-250 characters of letters, digits, '_', '-' or '.'.");
    if (typeof email !== "string" || !email.includes("@") || email.length > 250)
      throw badRequest("email must contain '@' and be at most 250 characters.");
    if (typeof password !== "string" || password.length < 8 || password.length > MAX_PASSWORD_LENGTH)
      throw badRequest("password must be 8-72 characters.");
    return c.json(await createUser(db, { username, email, password }), 200);
  });

  r.post("/login", async (c) => {
    const body = await readBody(c);
    const { username, password } = body;
    if (typeof username !== "string" || typeof password !== "string")
      throw badRequest("username and password are required.");
    const user = await verifyCredentials(db, username, password);
    if (!user) throw new ApiError(412, ErrorCode.wrongCredentials, "Wrong username or password.");
    return c.json({ token: await issueToken(secret, user) });
  });

  r.get("/user", (c) => c.json(getUser(db, c.var.userId)));

  return r;
}
