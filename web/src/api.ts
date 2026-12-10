const BASE = "/api/v1";
const TOKEN_KEY = "token";
export const EMPTY_DATE = "0001-01-01T00:00:00Z";

export class ApiError extends Error {
  status: number;
  code: number;
  constructor(status: number, code: number, message: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
  }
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

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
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
    throw new ApiError(0, 0, "サーバーに接続できません");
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
      if (typeof window !== "undefined") window.dispatchEvent(new Event("auth-changed"));
    }
    const e = (data ?? {}) as { code?: number; message?: string };
    throw new ApiError(res.status, e.code ?? 0, e.message ?? `リクエストに失敗しました (${res.status})`);
  }
  return data as T;
}

export const api = {
  get: <T>(path: string) => request<T>("GET", path),
  put: <T>(path: string, body?: unknown) => request<T>("PUT", path, body ?? {}),
  post: <T>(path: string, body?: unknown) => request<T>("POST", path, body ?? {}),
  delete: <T>(path: string) => request<T>("DELETE", path),
};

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
