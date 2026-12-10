const BASE = "/api/v1";
const TOKEN_KEY = "token";
export const EMPTY_DATE = "0001-01-01T00:00:00Z";

export class ApiError extends Error {
  status: number;
  code: number;
  /** The server's own (English) message, kept for debugging; `message` is the Japanese text for the UI. */
  detail: string;
  constructor(status: number, code: number, message: string, detail = "") {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.detail = detail;
  }
}

/** Japanese user-facing message for an HTTP status / server error code (status 0 = network failure). */
export function messageFor(status: number, code: number): string {
  if (status === 0) return "サーバーに接続できません";
  if (status === 412 || code === 1011) return "ユーザー名またはパスワードが違います";
  if (code === 1001) return "そのユーザー名は使われています";
  if (code === 1002) return "そのメールアドレスは使われています";
  if (code === 8001) return "そのラベルは既に付いています";
  if (code === 10005) return "最後の列は削除できません";
  if (status === 400 && code === 2002) return "入力内容が正しくありません";
  if (status === 401) return "ログインの有効期限が切れました。もう一度ログインしてください";
  if (status === 403) return "この操作を行う権限がありません";
  if (status === 404) return "対象が見つかりません";
  if (status === 413) return "送信内容が大きすぎます";
  return `エラーが発生しました（HTTP ${status}）`;
}

// While something holds the redirect (an open dialog with unsaved input), a 401 clears the token but the
// "auth-changed" event is deferred until release, so the dialog is not unmounted with the user's input (W2).
let authHolds = 0;
let authChangePending = false;

function notifyAuthChanged() {
  if (authHolds > 0) {
    authChangePending = true;
    return;
  }
  if (typeof window !== "undefined") window.dispatchEvent(new Event("auth-changed"));
}

/** Defers the 401 → login redirect until the returned release function is called. */
export function holdAuthRedirect(): () => void {
  authHolds++;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    authHolds--;
    if (authHolds === 0 && authChangePending) {
      authChangePending = false;
      notifyAuthChanged();
    }
  };
}

export function getToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}
export function setToken(token: string) {
  localStorage.setItem(TOKEN_KEY, token);
}
export function clearToken() {
  localStorage.removeItem(TOKEN_KEY);
}

async function send<T>(method: string, path: string, body?: unknown): Promise<{ data: T; headers: Headers }> {
  const headers: Record<string, string> = { Accept: "application/json" };
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers["Content-Type"] = "application/json";
  let res: Response;
  try {
    res = await fetch(`${BASE}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, 0, messageFor(0, 0));
  }
  const text = await res.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }
  if (!res.ok) {
    if (res.status === 401) {
      clearToken();
      notifyAuthChanged();
    }
    const e = (data ?? {}) as { code?: number; message?: string };
    const code = e.code ?? 0;
    throw new ApiError(res.status, code, messageFor(res.status, code), e.message ?? "");
  }
  return { data: data as T, headers: res.headers };
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  return (await send<T>(method, path, body)).data;
}

export const api = {
  get: <T>(path: string) => request<T>("GET", path),
  put: <T>(path: string, body?: unknown) => request<T>("PUT", path, body ?? {}),
  post: <T>(path: string, body?: unknown) => request<T>("POST", path, body ?? {}),
  delete: <T>(path: string) => request<T>("DELETE", path),
};

/** GETs every page of a paginated list (250 per page) by following `x-pagination-total-pages`. */
export async function getAll<T>(path: string): Promise<T[]> {
  const sep = path.includes("?") ? "&" : "?";
  const items: T[] = [];
  for (let page = 1; ; page++) {
    const { data, headers } = await send<T[] | null>("GET", `${path}${sep}per_page=250&page=${page}`);
    const chunk = data ?? [];
    items.push(...chunk);
    const total = Number(headers.get("x-pagination-total-pages") ?? "1");
    if (chunk.length === 0 || !(page < total)) return items;
  }
}

export type Label = { id: number; title: string; description?: string; hex_color?: string };
export type Task = {
  id: number;
  title: string;
  description: string;
  done: boolean;
  due_date: string;
  priority: number;
  project_id: number;
  bucket_id: number;
  index: number;
  identifier: string;
  labels: Label[] | null;
};
export type Bucket = { id: number; title: string; tasks: Task[] | null };
export type View = {
  id: number;
  title: string;
  view_kind: string;
  default_bucket_id?: number;
  done_bucket_id?: number;
};
export type Project = { id: number; title: string; description?: string; views?: View[] | null };

export function isEmptyDate(s: string | null | undefined): boolean {
  return !s || s.startsWith("0001-01-01");
}

export const PRIORITIES = ["未設定", "低", "中", "高", "緊急", "今すぐ"];

export function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : "エラーが発生しました";
}

async function getView(projectId: number, kind: string): Promise<View> {
  const views = await api.get<View[]>(`/projects/${projectId}/views`);
  const v = views.find((x) => x.view_kind === kind);
  if (!v) throw new ApiError(0, 0, "ビューが見つかりません");
  return v;
}
export const getKanbanView = (projectId: number) => getView(projectId, "kanban");
export const getListView = (projectId: number) => getView(projectId, "list");
