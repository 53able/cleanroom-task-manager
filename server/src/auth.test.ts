import { describe, expect, test } from "bun:test";
import { setup } from "./testkit";

const alice = { username: "alice", email: "alice@example.com", password: "correct-horse" };

describe("T2 auth", () => {
  // AC1: registration returns the public user shape and never leaks the password hash.
  test("register returns user without password", async () => {
    const { call } = setup();
    const res = await call("POST", "/register", undefined, alice);
    expect(res.status, `register expected 200, got ${res.status} ${JSON.stringify(res.body)}`).toBe(200);
    for (const k of ["id", "username", "email", "created", "updated"])
      expect(res.body, `user missing ${k}: ${JSON.stringify(res.body)}`).toHaveProperty(k);
    expect(res.body, `password must not be returned: ${JSON.stringify(res.body)}`).not.toHaveProperty("password");
    expect(res.body.created, `created must be RFC3339 UTC, got ${res.body.created}`).toMatch(
      /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/,
    );
  });

  // AC2: usernames are unique.
  test("duplicate username is 400", async () => {
    const { call } = setup();
    await call("POST", "/register", undefined, alice);
    const res = await call("POST", "/register", undefined, { ...alice, email: "other@example.com" });
    expect(res.status, `duplicate expected 400, got ${res.status}`).toBe(400);
    expect(res.body.code, `duplicate username code expected 1001, got ${JSON.stringify(res.body)}`).toBe(1001);
  });

  // Spec constraint: register input validation (username charset/length, email, password length).
  test("invalid registration input is 400", async () => {
    const { call } = setup();
    const cases = [
      { ...alice, username: "ab" },
      { ...alice, username: "has space" },
      { ...alice, email: "no-at-sign" },
      { ...alice, password: "short" },
      { ...alice, password: "x".repeat(73) },
    ];
    for (const body of cases) {
      const res = await call("POST", "/register", undefined, body);
      expect(res.status, `expected 400 for ${JSON.stringify(body)}, got ${res.status}`).toBe(400);
    }
  });

  // AC3: login returns a token that authenticates GET /user.
  test("login returns token usable for GET /user", async () => {
    const { call } = setup();
    await call("POST", "/register", undefined, alice);
    const login = await call("POST", "/login", undefined, { username: "alice", password: alice.password });
    expect(login.status, `login expected 200, got ${login.status} ${JSON.stringify(login.body)}`).toBe(200);
    expect(typeof login.body.token, `token expected string, got ${JSON.stringify(login.body)}`).toBe("string");
    const me = await call("GET", "/user", login.body.token);
    expect(me.status, `GET /user expected 200, got ${me.status}`).toBe(200);
    expect(me.body.username, `GET /user username mismatch: ${JSON.stringify(me.body)}`).toBe("alice");
    expect(me.body, "GET /user must not leak password").not.toHaveProperty("password");
  });

  // AC4: wrong password is 412 (not 401/403) to match the public API contract.
  test("wrong password is 412", async () => {
    const { call } = setup();
    await call("POST", "/register", undefined, alice);
    const res = await call("POST", "/login", undefined, { username: "alice", password: "wrong-password" });
    expect(res.status, `wrong password expected 412, got ${res.status}`).toBe(412);
    const unknown = await call("POST", "/login", undefined, { username: "nobody", password: "whatever1" });
    expect(unknown.status, `unknown user expected 412, got ${unknown.status}`).toBe(412);
  });

  // AC4: protected routes reject missing or forged tokens with 401.
  test("missing or invalid token is 401", async () => {
    const { call } = setup();
    const none = await call("GET", "/user");
    expect(none.status, `no token expected 401, got ${none.status}`).toBe(401);
    expect(none.body.code, `401 body must carry code: ${JSON.stringify(none.body)}`).toBe(11);
    const bad = await call("GET", "/user", "not.a.jwt");
    expect(bad.status, `bad token expected 401, got ${bad.status}`).toBe(401);
  });

  // A token signed with a different secret must not authenticate (secret is per-process).
  test("token from another secret is 401", async () => {
    const a = setup();
    await a.call("POST", "/register", undefined, alice);
    const login = await a.call("POST", "/login", undefined, { username: "alice", password: alice.password });
    const { createApp } = await import("./app");
    const { call } = await import("./testkit");
    const other = createApp(a.db, { jwtSecret: "different", log: () => {} });
    const res = await call(other, "GET", "/user", login.body.token);
    expect(res.status, `foreign-secret token expected 401, got ${res.status}`).toBe(401);
  });
});
