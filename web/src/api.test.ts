import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { ApiError, api, getToken, setToken } from "./api";

const store = new Map<string, string>();
const realFetch = globalThis.fetch;
let calls: { url: string; init: RequestInit }[] = [];

function stubFetch(status: number, body: unknown) {
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return new Response(JSON.stringify(body), {
      status,
      headers: { "content-type": "application/json" },
    });
  }) as unknown as typeof fetch;
}

beforeEach(() => {
  store.clear();
  calls = [];
  (globalThis as Record<string, unknown>).localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  };
});
afterEach(() => {
  globalThis.fetch = realFetch;
});

describe("api client", () => {
  test("attaches Bearer token and base path", async () => {
    setToken("abc");
    stubFetch(200, [{ id: 1 }]);
    const res = await api.get<{ id: number }[]>("/projects");
    expect(res).toEqual([{ id: 1 }]);
    expect(calls[0]?.url).toBe("/api/v1/projects");
    const headers = calls[0]?.init.headers as Record<string, string>;
    expect(headers.Authorization).toBe("Bearer abc");
  });

  test("sends JSON body with PUT", async () => {
    stubFetch(201, { id: 2 });
    await api.put("/projects", { title: "x" });
    expect(calls[0]?.init.method).toBe("PUT");
    expect(calls[0]?.init.body).toBe('{"title":"x"}');
    const headers = calls[0]?.init.headers as Record<string, string>;
    expect(headers.Authorization).toBeUndefined();
  });

  test("error body becomes ApiError", async () => {
    stubFetch(400, { code: 4001, message: "title must not be empty" });
    try {
      await api.post("/tasks/1", {});
      throw new Error("should fail");
    } catch (e) {
      expect(e).toBeInstanceOf(ApiError);
      const err = e as ApiError;
      expect(err.status).toBe(400);
      expect(err.code).toBe(4001);
      expect(err.message).toBe("title must not be empty");
    }
  });

  test("401 clears the token", async () => {
    setToken("stale");
    stubFetch(401, { code: 11, message: "missing token" });
    await expect(api.get("/user")).rejects.toBeInstanceOf(ApiError);
    expect(getToken()).toBeNull();
  });
});
