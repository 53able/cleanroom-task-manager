import type { Database } from "bun:sqlite";
import { type Context, Hono } from "hono";
import type { AppEnv } from "../app";
import { badRequest, deleted, ErrorCode, idParam, optInt, optNumber, optString, readBody, requireTitle } from "../http";
import {
  type BucketInput,
  bucketJson,
  createBucket,
  deleteBucket,
  listBuckets,
  loadOwnedBucket,
  loadOwnedKanbanView,
  updateBucket,
} from "../repo/buckets";
import { loadOwnedTask, taskJson, updateTask } from "../repo/tasks";

function bucketInput(body: Record<string, unknown>): BucketInput {
  return {
    title: optString(body, "title"),
    limit: optInt(body, "limit", 0, Number.MAX_SAFE_INTEGER),
    position: optNumber(body, "position", -Number.MAX_VALUE, Number.MAX_VALUE),
  };
}

const ids = (c: Context) => ({
  project: idParam(c, "id", ErrorCode.projectNotFound, "The project"),
  view: idParam(c, "view", ErrorCode.viewNotFound, "The project view"),
});
const bid = (c: Context) => idParam(c, "bucket", ErrorCode.bucketNotFound, "The bucket");

export function bucketRoutes(db: Database) {
  const r = new Hono<AppEnv>();
  const base = "/projects/:id/views/:view/buckets";

  r.get(base, (c) => {
    const { project, view } = ids(c);
    const v = loadOwnedKanbanView(db, c.var.userId, project, view);
    return c.json(listBuckets(db, v.id).map((b) => bucketJson(db, b)));
  });

  r.put(base, async (c) => {
    const { project, view } = ids(c);
    const v = loadOwnedKanbanView(db, c.var.userId, project, view);
    const input = bucketInput(await readBody(c));
    const row = createBucket(db, c.var.userId, v.id, { ...input, title: requireTitle(input.title) });
    return c.json(bucketJson(db, row), 201);
  });

  r.post(`${base}/:bucket`, async (c) => {
    const { project, view } = ids(c);
    const { bucket } = loadOwnedBucket(db, c.var.userId, project, view, bid(c));
    const input = bucketInput(await readBody(c));
    if (input.title !== undefined) input.title = requireTitle(input.title);
    return c.json(bucketJson(db, updateBucket(db, bucket, input)));
  });

  r.delete(`${base}/:bucket`, (c) => {
    const { project, view } = ids(c);
    const owned = loadOwnedBucket(db, c.var.userId, project, view, bid(c));
    deleteBucket(db, owned.view, owned.bucket);
    return c.json(deleted);
  });

  // Moves a task into this bucket; done is synced with the view's done bucket (AC15).
  r.post(`${base}/:bucket/tasks`, async (c) => {
    const { project, view } = ids(c);
    const { view: v, bucket } = loadOwnedBucket(db, c.var.userId, project, view, bid(c));
    const taskId = optInt(await readBody(c), "task_id", 1, Number.MAX_SAFE_INTEGER);
    if (taskId === undefined) throw badRequest("task_id is required.");
    const task = loadOwnedTask(db, c.var.userId, taskId);
    if (task.project_id !== project) throw badRequest("The task does not belong to this project.");
    const updated = updateTask(db, c.var.userId, taskId, { bucket_id: bucket.id });
    return c.json({ task_id: taskId, bucket_id: bucket.id, project_view_id: v.id, task: taskJson(db, updated) });
  });

  return r;
}
