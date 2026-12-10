import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { ApiError, api, getAll, getToken, holdAuthRedirect, messageFor, setToken } from "./api";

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

  // The UI shows ApiError.message, so it is Japanese (W4); the server's English text is kept in `detail`.
  test("error body becomes ApiError with a Japanese message", async () => {
    stubFetch(400, { code: 2002, message: "title must not be empty" });
    try {
      await api.post("/tasks/1", {});
      throw new Error("should fail");
    } catch (e) {
      expect(e).toBeInstanceOf(ApiError);
      const err = e as ApiError;
      expect(err.status).toBe(400);
      expect(err.code).toBe(2002);
      expect(err.message, "user-facing message is Japanese").toBe("入力内容が正しくありません");
      expect(err.detail, "server message kept for debugging").toBe("title must not be empty");
    }
  });

  test("401 clears the token", async () => {
    setToken("stale");
    stubFetch(401, { code: 11, message: "missing token" });
    await expect(api.get("/user")).rejects.toBeInstanceOf(ApiError);
    expect(getToken()).toBeNull();
  });
  // [review-fix W2] While a dialog holds the redirect, a 401 clears the token but must not fire auth-changed
  // (that would unmount the dialog and lose the form); the event fires once the hold is released.
  test("401 during a held redirect defers auth-changed until release", async () => {
    const events: string[] = [];
    const target = new EventTarget();
    target.addEventListener("auth-changed", () => events.push("auth-changed"));
    (globalThis as Record<string, unknown>).window = target;
    try {
      setToken("stale");
      const release = holdAuthRedirect();
      stubFetch(401, { code: 11, message: "expired" });
      await expect(api.post("/tasks/1", {})).rejects.toBeInstanceOf(ApiError);
      expect(getToken(), "token cleared immediately").toBeNull();
      expect(events, "no auth-changed while held").toEqual([]);
      release();
      expect(events, "auth-changed fires on release").toEqual(["auth-changed"]);
      release();
      expect(events, "releasing twice does not fire again").toEqual(["auth-changed"]);
      await expect(api.get("/user")).rejects.toBeInstanceOf(ApiError);
      expect(events, "without a hold, 401 fires immediately").toEqual(["auth-changed", "auth-changed"]);
    } finally {
      delete (globalThis as Record<string, unknown>).window;
    }
  });
});

// [review-fix B1] Lists are paginated server-side (default 50/page); reading only page 1 silently dropped items.
describe("getAll", () => {
  test("follows x-pagination-total-pages and concatenates pages", async () => {
    const pages: Record<string, unknown[]> = { "1": [{ id: 1 }, { id: 2 }], "2": [{ id: 3 }] };
    globalThis.fetch = (async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      const page = new URL(url, "http://x").searchParams.get("page") ?? "1";
      return new Response(JSON.stringify(pages[page] ?? []), {
        status: 200,
        headers: { "content-type": "application/json", "x-pagination-total-pages": "2" },
      });
    }) as unknown as typeof fetch;
    const all = await getAll<{ id: number }>("/projects");
    expect(all, "items from both pages").toEqual([{ id: 1 }, { id: 2 }, { id: 3 }]);
    expect(
      calls.map((c) => c.url),
      "requests page 1 and 2 with per_page=250",
    ).toEqual(["/api/v1/projects?per_page=250&page=1", "/api/v1/projects?per_page=250&page=2"]);
  });

  test("keeps existing query parameters and stops without a pages header", async () => {
    stubFetch(200, [{ id: 1 }]);
    const all = await getAll<{ id: number }>("/tasks?s=a");
    expect(all, "single page").toEqual([{ id: 1 }]);
    expect(calls.length, "no header means one request").toBe(1);
    expect(calls[0]?.url, "appends with &").toBe("/api/v1/tasks?s=a&per_page=250&page=1");
  });
});

// [review-fix W4] Status/code → Japanese messages shown in role=alert.
describe("messageFor", () => {
  const cases: [number, number, string][] = [
    [412, 1011, "ユーザー名またはパスワードが違います"],
    [400, 2002, "入力内容が正しくありません"],
    [400, 1001, "そのユーザー名は使われています"],
    [400, 1002, "そのメールアドレスは使われています"],
    [400, 8001, "そのラベルは既に付いています"],
    [400, 10005, "最後の列は削除できません"],
    [0, 0, "サーバーに接続できません"],
    [500, 500, "エラーが発生しました（HTTP 500）"],
    [418, 0, "エラーが発生しました（HTTP 418）"],
  ];
  for (const [status, code, want] of cases)
    test(`${status}/${code} → ${want}`, () => {
      expect(messageFor(status, code), `message for HTTP ${status} code ${code}`).toBe(want);
    });

  test("network failure becomes サーバーに接続できません", async () => {
    globalThis.fetch = (async () => {
      throw new TypeError("fetch failed");
    }) as unknown as typeof fetch;
    await expect(api.get("/user")).rejects.toThrow("サーバーに接続できません");
  });
});
