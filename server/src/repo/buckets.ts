import type { Database } from "bun:sqlite";
import { badRequest, ErrorCode, notFound, now, ZERO_DATE } from "../http";
import { loadOwnedView, type ViewRow } from "./projects";
import { type TaskRow, taskJson } from "./tasks";
import { getUser } from "./users";

export type BucketRow = {
  id: number;
  project_view_id: number;
  title: string;
  position: number;
  limit: number;
  created_by: number;
  created: string;
  updated: string;
};

export function listBuckets(db: Database, viewId: number): BucketRow[] {
  return db
    .query<BucketRow, [number]>("SELECT * FROM buckets WHERE project_view_id = ? ORDER BY position, id")
    .all(viewId);
}

/** Bucket with its tasks (ordered by position) and count. */
export function bucketJson(db: Database, b: BucketRow) {
  const tasks = db
    .query<TaskRow, [number]>("SELECT * FROM tasks WHERE bucket_id = ? ORDER BY position, id")
    .all(b.id)
    .map((t) => taskJson(db, t));
  return { ...b, count: tasks.length, tasks, created_by: getUser(db, b.created_by) };
}

/** Owner check for buckets: project owned (404/403), view in project (404), kanban view (400), bucket in view (404). */
export function loadOwnedKanbanView(db: Database, userId: number, projectId: number, viewId: number): ViewRow {
  const view = loadOwnedView(db, userId, projectId, viewId);
  if (view.view_kind !== "kanban") throw badRequest("Buckets exist only on kanban views.");
  return view;
}

export function loadOwnedBucket(
  db: Database,
  userId: number,
  projectId: number,
  viewId: number,
  bucketId: number,
): { view: ViewRow; bucket: BucketRow } {
  const view = loadOwnedKanbanView(db, userId, projectId, viewId);
  const bucket = db
    .query<BucketRow, [number, number]>("SELECT * FROM buckets WHERE id = ? AND project_view_id = ?")
    .get(bucketId, view.id);
  if (!bucket) throw notFound(ErrorCode.bucketNotFound, "The bucket");
  return { view, bucket };
}

export type BucketInput = { title?: string; limit?: number; position?: number };

export function createBucket(db: Database, userId: number, viewId: number, input: BucketInput & { title: string }) {
  const ts = now();
  const position =
    input.position ??
    db
      .query<{ p: number }, [number]>(
        "SELECT COALESCE(MAX(position), 0) + 1 AS p FROM buckets WHERE project_view_id = ?",
      )
      .get(viewId)?.p ??
    1;
  const row = db
    .query<BucketRow, [number, string, number, number, number, string, string]>(
      `INSERT INTO buckets (project_view_id, title, position, "limit", created_by, created, updated)
       VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING *`,
    )
    .get(viewId, input.title, position, input.limit ?? 0, userId, ts, ts);
  if (!row) throw new Error("bucket insert returned no row");
  return row;
}

export function updateBucket(db: Database, bucket: BucketRow, input: BucketInput): BucketRow {
  const next = {
    title: input.title ?? bucket.title,
    position: input.position ?? bucket.position,
    limit: input.limit ?? bucket.limit,
  };
  const row = db
    .query<BucketRow, [string, number, number, string, number]>(
      `UPDATE buckets SET title = ?, position = ?, "limit" = ?, updated = ? WHERE id = ? RETURNING *`,
    )
    .get(next.title, next.position, next.limit, now(), bucket.id);
  if (!row) throw new Error("bucket update returned no row");
  return row;
}

/**
 * Deletes a bucket, moving its tasks to the default bucket. Deleting the default promotes the leftmost
 * remaining bucket; deleting the done bucket clears done_bucket_id. The last bucket cannot be deleted.
 */
export function deleteBucket(db: Database, view: ViewRow, bucket: BucketRow): void {
  db.transaction(() => {
    const remaining = listBuckets(db, view.id).filter((b) => b.id !== bucket.id);
    const first = remaining[0];
    if (!first) throw badRequest("You cannot delete the last bucket of a view.", ErrorCode.lastBucket);
    const defaultId =
      view.default_bucket_id === bucket.id || !view.default_bucket_id ? first.id : view.default_bucket_id;
    const doneId = view.done_bucket_id === bucket.id ? 0 : view.done_bucket_id;
    const ts = now();
    db.run("UPDATE project_views SET default_bucket_id = ?, done_bucket_id = ?, updated = ? WHERE id = ?", [
      defaultId,
      doneId,
      ts,
      view.id,
    ]);
    // Tasks leaving the done bucket become undone; tasks landing in the done bucket become done.
    const done = defaultId === doneId && doneId !== 0 ? 1 : view.done_bucket_id === bucket.id ? 0 : null;
    if (done === null)
      db.run("UPDATE tasks SET bucket_id = ?, updated = ? WHERE bucket_id = ?", [defaultId, ts, bucket.id]);
    else
      db.run(
        `UPDATE tasks SET bucket_id = ?, done = ?, done_at = CASE WHEN ? = 1 AND done = 0 THEN ? WHEN ? = 0 THEN ? ELSE done_at END,
         updated = ? WHERE bucket_id = ?`,
        [defaultId, done, done, ts, done, ZERO_DATE, ts, bucket.id],
      );
    db.run("DELETE FROM buckets WHERE id = ?", [bucket.id]);
  }).immediate();
}
