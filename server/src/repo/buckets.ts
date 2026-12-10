import type { Database } from "bun:sqlite";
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
