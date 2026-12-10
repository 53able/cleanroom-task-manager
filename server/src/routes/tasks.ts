import type { Database } from "bun:sqlite";
import { type Context, Hono } from "hono";
import type { AppEnv } from "../app";
import {
  deleted,
  ErrorCode,
  idParam,
  optBool,
  optInt,
  optNumber,
  optString,
  parseDate,
  parsePage,
  readBody,
  requireTitle,
  setPageHeaders,
} from "../http";
import { bucketJson, listBuckets } from "../repo/buckets";
import { loadOwnedProject, loadOwnedView } from "../repo/projects";
import {
  createTask,
  deleteTask,
  listTasks,
  loadOwnedTask,
  orderBy,
  type TaskInput,
  taskJson,
  updateTask,
} from "../repo/tasks";

function taskInput(body: Record<string, unknown>): TaskInput {
  const date = (k: string) => (k in body ? parseDate(body[k], k) : undefined);
  return {
    title: optString(body, "title"),
    description: optString(body, "description", 1_000_000),
    done: optBool(body, "done"),
    due_date: date("due_date"),
    start_date: date("start_date"),
    end_date: date("end_date"),
    priority: optInt(body, "priority", 0, 5),
    percent_done: optNumber(body, "percent_done", 0, 1),
    hex_color: optString(body, "hex_color", 7),
    project_id: optInt(body, "project_id", 1, Number.MAX_SAFE_INTEGER),
    bucket_id: optInt(body, "bucket_id", 0, Number.MAX_SAFE_INTEGER),
    position: optNumber(body, "position", -Number.MAX_VALUE, Number.MAX_VALUE),
  };
}

/** Accepts both `sort_by=a&sort_by=b` and `sort_by[]=a`. Default is id ascending. */
function sortParams(c: Context): string {
  const q = (k: string) => [...(c.req.queries(k) ?? []), ...(c.req.queries(`${k}[]`) ?? [])];
  return orderBy(q("sort_by"), q("order_by"));
}

const tid = (c: Context) => idParam(c, "id", ErrorCode.taskNotFound, "The task");
const pid = (c: Context) => idParam(c, "id", ErrorCode.projectNotFound, "The project");

export function taskRoutes(db: Database) {
  const r = new Hono<AppEnv>();

  r.put("/projects/:id/tasks", async (c) => {
    const projectId = pid(c);
    loadOwnedProject(db, c.var.userId, projectId);
    const input = taskInput(await readBody(c));
    const row = createTask(db, c.var.userId, projectId, { ...input, title: requireTitle(input.title) });
    return c.json(taskJson(db, row), 201);
  });

  r.get("/tasks", (c) => {
    const page = parsePage(c);
    const { items, total } = listTasks(
      db,
      { ownerId: c.var.userId },
      { s: c.req.query("s") ?? "", order: sortParams(c), page },
    );
    setPageHeaders(c, page, total, items.length);
    return c.json(items.map((t) => taskJson(db, t)));
  });

  r.get("/tasks/:id", (c) => c.json(taskJson(db, loadOwnedTask(db, c.var.userId, tid(c)))));

  r.post("/tasks/:id", async (c) => {
    const id = tid(c);
    loadOwnedTask(db, c.var.userId, id);
    const input = taskInput(await readBody(c));
    if (input.title !== undefined) input.title = requireTitle(input.title);
    return c.json(taskJson(db, updateTask(db, c.var.userId, id, input)));
  });

  r.delete("/tasks/:id", (c) => {
    deleteTask(db, c.var.userId, tid(c));
    return c.json(deleted);
  });

  r.get("/projects/:id/views/:view/tasks", (c) => {
    const projectId = pid(c);
    const viewId = idParam(c, "view", ErrorCode.viewNotFound, "The project view");
    const view = loadOwnedView(db, c.var.userId, projectId, viewId);
    if (view.view_kind === "kanban") return c.json(listBuckets(db, view.id).map((b) => bucketJson(db, b)));
    const page = parsePage(c);
    const { items, total } = listTasks(db, { projectId }, { s: c.req.query("s") ?? "", order: sortParams(c), page });
    setPageHeaders(c, page, total, items.length);
    return c.json(items.map((t) => taskJson(db, t)));
  });

  return r;
}
