import type { Database } from "bun:sqlite";
import { type Context, Hono } from "hono";
import type { AppEnv } from "../app";
import {
  badRequest,
  deleted,
  ErrorCode,
  idParam,
  optInt,
  optString,
  parsePage,
  readBody,
  requireTitle,
  setPageHeaders,
} from "../http";
import {
  attachLabel,
  createLabel,
  deleteLabel,
  detachLabel,
  type LabelInput,
  labelJson,
  labelsForTask,
  listLabels,
  loadOwnedLabel,
  replaceLabels,
  updateLabel,
} from "../repo/labels";
import { loadOwnedTask } from "../repo/tasks";

function labelInput(body: Record<string, unknown>): LabelInput {
  return {
    title: optString(body, "title"),
    description: optString(body, "description", 100_000),
    hex_color: optString(body, "hex_color", 7),
  };
}

const lid = (c: Context, name = "id") => idParam(c, name, ErrorCode.labelNotFound, "The label");
const tid = (c: Context) => idParam(c, "id", ErrorCode.taskNotFound, "The task");

export function labelRoutes(db: Database) {
  const r = new Hono<AppEnv>();

  r.get("/labels", (c) => {
    const page = parsePage(c);
    const { items, total } = listLabels(db, c.var.userId, c.req.query("s") ?? "", page);
    setPageHeaders(c, page, total, items.length);
    return c.json(items.map((l) => labelJson(db, l)));
  });

  r.put("/labels", async (c) => {
    const input = labelInput(await readBody(c));
    return c.json(labelJson(db, createLabel(db, c.var.userId, { ...input, title: requireTitle(input.title) })), 201);
  });

  r.get("/labels/:id", (c) => c.json(labelJson(db, loadOwnedLabel(db, c.var.userId, lid(c)))));

  // Label update is PUT /labels/{id} in the public API (not POST).
  r.put("/labels/:id", async (c) => {
    const label = loadOwnedLabel(db, c.var.userId, lid(c));
    const input = labelInput(await readBody(c));
    if (input.title !== undefined) input.title = requireTitle(input.title);
    return c.json(labelJson(db, updateLabel(db, label, input)));
  });

  r.delete("/labels/:id", (c) => {
    const label = loadOwnedLabel(db, c.var.userId, lid(c));
    deleteLabel(db, label.id);
    return c.json(deleted);
  });

  r.get("/tasks/:id/labels", (c) => {
    const task = loadOwnedTask(db, c.var.userId, tid(c));
    const all = labelsForTask(db, task.id);
    const page = parsePage(c);
    const items = all.slice(page.offset, page.offset + page.limit);
    setPageHeaders(c, page, all.length, items.length);
    return c.json(items);
  });

  r.put("/tasks/:id/labels", async (c) => {
    const task = loadOwnedTask(db, c.var.userId, tid(c));
    const labelId = optInt(await readBody(c), "label_id", 1, Number.MAX_SAFE_INTEGER);
    if (labelId === undefined) throw badRequest("label_id is required.");
    loadOwnedLabel(db, c.var.userId, labelId);
    return c.json(attachLabel(db, task.id, labelId), 201);
  });

  r.delete("/tasks/:id/labels/:label", (c) => {
    const task = loadOwnedTask(db, c.var.userId, tid(c));
    const label = loadOwnedLabel(db, c.var.userId, lid(c, "label"));
    detachLabel(db, task.id, label.id);
    return c.json(deleted);
  });

  r.post("/tasks/:id/labels/bulk", async (c) => {
    const task = loadOwnedTask(db, c.var.userId, tid(c));
    const body = await readBody(c);
    if (!Array.isArray(body.labels)) throw badRequest("labels must be an array of {id}.");
    const ids = body.labels.map((l: unknown) => {
      const id = typeof l === "object" && l !== null ? (l as { id?: unknown }).id : undefined;
      if (typeof id !== "number" || !Number.isInteger(id) || id <= 0)
        throw badRequest("labels must be an array of {id}.");
      return loadOwnedLabel(db, c.var.userId, id).id;
    });
    replaceLabels(db, task.id, ids);
    return c.json({ labels: labelsForTask(db, task.id) }, 201);
  });

  return r;
}
