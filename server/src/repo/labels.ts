import type { Database } from "bun:sqlite";
import { badRequest, ErrorCode, forbidden, notFound, now, type Page } from "../http";
import { getUser } from "./users";

export type LabelRow = {
  id: number;
  title: string;
  description: string;
  hex_color: string;
  created_by: number;
  created: string;
  updated: string;
};

export type LabelInput = { title?: string; description?: string; hex_color?: string };

/** The single owner check for labels: unknown → 404, someone else's → 403. */
export function loadOwnedLabel(db: Database, userId: number, id: number): LabelRow {
  const row = db.query<LabelRow, [number]>("SELECT * FROM labels WHERE id = ?").get(id);
  if (!row) throw notFound(ErrorCode.labelNotFound, "The label");
  if (row.created_by !== userId) throw forbidden();
  return row;
}

export function labelJson(db: Database, l: LabelRow) {
  return { ...l, created_by: getUser(db, l.created_by) };
}

export function labelsForTask(db: Database, taskId: number) {
  return db
    .query<LabelRow, [number]>(
      "SELECT l.* FROM labels l JOIN label_tasks lt ON lt.label_id = l.id WHERE lt.task_id = ? ORDER BY l.id",
    )
    .all(taskId)
    .map((l) => labelJson(db, l));
}

export function listLabels(db: Database, userId: number, s: string, page: Page): { items: LabelRow[]; total: number } {
  const where = "created_by = ? AND title LIKE ? ESCAPE '\\'";
  const like = `%${s.replace(/[\\%_]/g, (m) => `\\${m}`)}%`;
  const total =
    db.query<{ n: number }, [number, string]>(`SELECT COUNT(*) AS n FROM labels WHERE ${where}`).get(userId, like)?.n ??
    0;
  const items = db
    .query<LabelRow, [number, string, number, number]>(
      `SELECT * FROM labels WHERE ${where} ORDER BY id LIMIT ? OFFSET ?`,
    )
    .all(userId, like, page.limit, page.offset);
  return { items, total };
}

export function createLabel(db: Database, userId: number, input: LabelInput & { title: string }): LabelRow {
  const ts = now();
  const row = db
    .query<LabelRow, [string, string, string, number, string, string]>(
      "INSERT INTO labels (title, description, hex_color, created_by, created, updated) VALUES (?, ?, ?, ?, ?, ?) RETURNING *",
    )
    .get(input.title, input.description ?? "", input.hex_color ?? "", userId, ts, ts);
  if (!row) throw new Error("label insert returned no row");
  return row;
}

export function updateLabel(db: Database, label: LabelRow, input: LabelInput): LabelRow {
  const row = db
    .query<LabelRow, [string, string, string, string, number]>(
      "UPDATE labels SET title = ?, description = ?, hex_color = ?, updated = ? WHERE id = ? RETURNING *",
    )
    .get(
      input.title ?? label.title,
      input.description ?? label.description,
      input.hex_color ?? label.hex_color,
      now(),
      label.id,
    );
  if (!row) throw new Error("label update returned no row");
  return row;
}

export function deleteLabel(db: Database, id: number): void {
  db.run("DELETE FROM labels WHERE id = ?", [id]);
}

/** Caller must have checked ownership of both task and label. Duplicate → 400. */
export function attachLabel(db: Database, taskId: number, labelId: number): { label_id: number; created: string } {
  if (db.query("SELECT 1 FROM label_tasks WHERE task_id = ? AND label_id = ?").get(taskId, labelId))
    throw badRequest("This label already exists on the task.", ErrorCode.labelAlreadyOnTask);
  const created = now();
  db.run("INSERT INTO label_tasks (task_id, label_id, created) VALUES (?, ?, ?)", [taskId, labelId, created]);
  return { label_id: labelId, created };
}

export function detachLabel(db: Database, taskId: number, labelId: number): void {
  const res = db.run("DELETE FROM label_tasks WHERE task_id = ? AND label_id = ?", [taskId, labelId]);
  if (res.changes === 0) throw notFound(ErrorCode.labelNotOnTask, "The label on this task");
}

/** Replaces the task's labels with exactly `labelIds` (caller checked ownership). */
export function replaceLabels(db: Database, taskId: number, labelIds: number[]): void {
  db.transaction(() => {
    db.run("DELETE FROM label_tasks WHERE task_id = ?", [taskId]);
    const ts = now();
    for (const id of new Set(labelIds))
      db.run("INSERT INTO label_tasks (task_id, label_id, created) VALUES (?, ?, ?)", [taskId, id, ts]);
  }).immediate();
}
