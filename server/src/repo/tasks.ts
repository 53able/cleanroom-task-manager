import type { Database } from "bun:sqlite";
import { badRequest, ErrorCode, forbidden, notFound, now, type Page, ZERO_DATE } from "../http";
import { labelsForTask } from "./labels";
import { kanbanView, loadOwnedProject } from "./projects";
import { getUser } from "./users";

export type TaskRow = {
  id: number;
  title: string;
  description: string;
  done: number;
  done_at: string;
  due_date: string;
  start_date: string;
  end_date: string;
  priority: number;
  percent_done: number;
  hex_color: string;
  project_id: number;
  index: number;
  bucket_id: number;
  position: number;
  created_by: number;
  created: string;
  updated: string;
};

export type TaskInput = {
  title?: string;
  description?: string;
  done?: boolean;
  due_date?: string;
  start_date?: string;
  end_date?: string;
  priority?: number;
  percent_done?: number;
  hex_color?: string;
  project_id?: number;
  bucket_id?: number;
  position?: number;
};

/** The single owner check for tasks (owner of the task's project): unknown → 404, foreign → 403. */
export function loadOwnedTask(db: Database, userId: number, id: number): TaskRow {
  const row = db
    .query<TaskRow & { owner_id: number }, [number]>(
      "SELECT t.*, p.owner_id FROM tasks t JOIN projects p ON p.id = t.project_id WHERE t.id = ?",
    )
    .get(id);
  if (!row) throw notFound(ErrorCode.taskNotFound, "The task");
  if (row.owner_id !== userId) throw forbidden();
  const { owner_id: _o, ...task } = row;
  return task;
}

export function taskJson(db: Database, t: TaskRow) {
  return {
    ...t,
    done: t.done === 1,
    identifier: `#${t.index}`,
    labels: labelsForTask(db, t.id),
    created_by: getUser(db, t.created_by),
  };
}

const SORTABLE = new Set([
  "id",
  "title",
  "description",
  "done",
  "done_at",
  "due_date",
  "start_date",
  "end_date",
  "priority",
  "percent_done",
  "created",
  "updated",
  "position",
  "index",
  "project_id",
]);
const DATE_FIELDS = new Set(["done_at", "due_date", "start_date", "end_date"]);

/** Builds a safe ORDER BY from whitelisted fields. Unset dates sort last in ascending order. */
export function orderBy(sortBy: string[], orderBy: string[]): string {
  const parts: string[] = [];
  sortBy.forEach((field, i) => {
    if (!SORTABLE.has(field)) throw badRequest(`sort_by: unknown field "${field}".`);
    const dir = (orderBy[i] ?? orderBy[0] ?? "asc").toLowerCase();
    if (dir !== "asc" && dir !== "desc") throw badRequest("order_by must be asc or desc.");
    if (DATE_FIELDS.has(field) && dir === "asc") parts.push(`(t.${field} = '${ZERO_DATE}') ASC`);
    parts.push(`t."${field}" ${dir.toUpperCase()}`);
  });
  parts.push("t.id ASC");
  return parts.join(", ");
}

export function listTasks(
  db: Database,
  scope: { ownerId: number } | { projectId: number },
  opts: { s: string; order: string; page: Page },
): { items: TaskRow[]; total: number } {
  const [scopeSql, scopeVal] =
    "ownerId" in scope ? ["p.owner_id = ?", scope.ownerId] : ["t.project_id = ?", scope.projectId];
  const where = `${scopeSql} AND t.title LIKE ? ESCAPE '\\'`;
  const like = `%${opts.s.replace(/[\\%_]/g, (m) => `\\${m}`)}%`;
  const from = "FROM tasks t JOIN projects p ON p.id = t.project_id";
  const total =
    db.query<{ n: number }, [number, string]>(`SELECT COUNT(*) AS n ${from} WHERE ${where}`).get(scopeVal, like)?.n ??
    0;
  const items = db
    .query<TaskRow, [number, string, number, number]>(
      `SELECT t.* ${from} WHERE ${where} ORDER BY ${opts.order} LIMIT ? OFFSET ?`,
    )
    .all(scopeVal, like, opts.page.limit, opts.page.offset);
  return { items, total };
}

function nextIndex(db: Database, projectId: number): number {
  return (
    db
      .query<{ n: number }, [number]>('SELECT COALESCE(MAX("index"), 0) + 1 AS n FROM tasks WHERE project_id = ?')
      .get(projectId)?.n ?? 1
  );
}

/**
 * Keeps bucket and done in sync for the project's kanban view (AC15):
 * a changed bucket alone drives done (in the done bucket ⇔ done; a conflicting `done` in the request is ignored);
 * otherwise a changed done drives the bucket (done → done bucket, undone while in done bucket → default bucket).
 */
function syncBucketDone(
  db: Database,
  projectId: number,
  prev: { bucket_id: number; done: boolean },
  req: { bucket_id?: number; done?: boolean },
): { bucket_id: number; done: boolean } {
  const view = kanbanView(db, projectId);
  if (!view) return { bucket_id: prev.bucket_id, done: req.done ?? prev.done };
  const doneBucket = view.done_bucket_id;
  if (req.bucket_id !== undefined && req.bucket_id !== 0 && req.bucket_id !== prev.bucket_id) {
    const ok = db.query("SELECT 1 FROM buckets WHERE id = ? AND project_view_id = ?").get(req.bucket_id, view.id);
    if (!ok) throw badRequest("bucket_id does not belong to this project's kanban view.");
    // With a done bucket, the target bucket alone decides done (a conflicting req.done is ignored).
    const done = doneBucket ? req.bucket_id === doneBucket : (req.done ?? prev.done);
    return { bucket_id: req.bucket_id, done };
  }
  if (req.done !== undefined && req.done !== prev.done) {
    let bucket = prev.bucket_id;
    if (req.done && doneBucket) bucket = doneBucket;
    else if (!req.done && doneBucket && bucket === doneBucket) bucket = view.default_bucket_id;
    return { bucket_id: bucket, done: req.done };
  }
  return prev;
}

function defaultBucket(db: Database, projectId: number): number {
  return kanbanView(db, projectId)?.default_bucket_id ?? 0;
}

export function createTask(
  db: Database,
  userId: number,
  projectId: number,
  input: TaskInput & { title: string },
): TaskRow {
  loadOwnedProject(db, userId, projectId);
  // BEGIN IMMEDIATE takes the write lock before reading MAX(index), so concurrent creates cannot collide (AC23).
  return db
    .transaction(() => {
      const ts = now();
      const { bucket_id, done } = syncBucketDone(
        db,
        projectId,
        { bucket_id: defaultBucket(db, projectId), done: false },
        { bucket_id: input.bucket_id, done: input.done },
      );
      const row = db
        .query<TaskRow, (string | number)[]>(
          `INSERT INTO tasks (title, description, done, done_at, due_date, start_date, end_date, priority, percent_done,
          hex_color, project_id, "index", bucket_id, created_by, created, updated)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING *`,
        )
        .get(
          input.title,
          input.description ?? "",
          done ? 1 : 0,
          done ? ts : ZERO_DATE,
          input.due_date ?? ZERO_DATE,
          input.start_date ?? ZERO_DATE,
          input.end_date ?? ZERO_DATE,
          input.priority ?? 0,
          input.percent_done ?? 0,
          input.hex_color ?? "",
          projectId,
          nextIndex(db, projectId),
          bucket_id,
          userId,
          ts,
          ts,
        );
      if (!row) throw new Error("task insert returned no row");
      const position = input.position ?? row.id;
      db.run("UPDATE tasks SET position = ? WHERE id = ?", [position, row.id]);
      return { ...row, position };
    })
    .immediate();
}

export function updateTask(db: Database, userId: number, id: number, input: TaskInput): TaskRow {
  const cur = loadOwnedTask(db, userId, id);
  return db
    .transaction(() => {
      const ts = now();
      const next: TaskRow = {
        ...cur,
        title: input.title ?? cur.title,
        description: input.description ?? cur.description,
        due_date: input.due_date ?? cur.due_date,
        start_date: input.start_date ?? cur.start_date,
        end_date: input.end_date ?? cur.end_date,
        priority: input.priority ?? cur.priority,
        percent_done: input.percent_done ?? cur.percent_done,
        hex_color: input.hex_color ?? cur.hex_color,
        position: input.position ?? cur.position,
        updated: ts,
      };
      let synced: { bucket_id: number; done: boolean };
      if (input.project_id !== undefined && input.project_id !== cur.project_id) {
        loadOwnedProject(db, userId, input.project_id);
        next.project_id = input.project_id;
        next.index = nextIndex(db, input.project_id);
        // The old bucket_id belongs to the old project; start from the target's default bucket.
        synced = syncBucketDone(
          db,
          input.project_id,
          { bucket_id: defaultBucket(db, input.project_id), done: false },
          { done: input.done ?? cur.done === 1 },
        );
      } else {
        synced = syncBucketDone(db, cur.project_id, { bucket_id: cur.bucket_id, done: cur.done === 1 }, input);
      }
      next.bucket_id = synced.bucket_id;
      next.done = synced.done ? 1 : 0;
      if (next.done !== cur.done) next.done_at = next.done ? ts : ZERO_DATE;
      db.run(
        `UPDATE tasks SET title = ?, description = ?, done = ?, done_at = ?, due_date = ?, start_date = ?, end_date = ?,
        priority = ?, percent_done = ?, hex_color = ?, project_id = ?, "index" = ?, bucket_id = ?, position = ?, updated = ?
       WHERE id = ?`,
        [
          next.title,
          next.description,
          next.done,
          next.done_at,
          next.due_date,
          next.start_date,
          next.end_date,
          next.priority,
          next.percent_done,
          next.hex_color,
          next.project_id,
          next.index,
          next.bucket_id,
          next.position,
          next.updated,
          id,
        ],
      );
      return next;
    })
    .immediate();
}

export function deleteTask(db: Database, userId: number, id: number): void {
  loadOwnedTask(db, userId, id);
  db.run("DELETE FROM tasks WHERE id = ?", [id]);
}
