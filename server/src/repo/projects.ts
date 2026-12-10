import type { Database } from "bun:sqlite";
import { badRequest, ErrorCode, forbidden, notFound, now, type Page } from "../http";
import { getUser } from "./users";

export type ProjectRow = {
  id: number;
  title: string;
  description: string;
  identifier: string;
  hex_color: string;
  is_archived: number;
  parent_project_id: number;
  position: number;
  owner_id: number;
  created: string;
  updated: string;
};

export type ViewRow = {
  id: number;
  project_id: number;
  title: string;
  view_kind: string;
  position: number;
  bucket_configuration_mode: string;
  default_bucket_id: number;
  done_bucket_id: number;
  created: string;
  updated: string;
};

export type ProjectInput = {
  title?: string;
  description?: string;
  identifier?: string;
  hex_color?: string;
  is_archived?: boolean;
  parent_project_id?: number;
  position?: number;
};

/** The single owner check for projects: unknown id → 404, someone else's → 403. */
export function loadOwnedProject(db: Database, userId: number, id: number): ProjectRow {
  const row = db.query<ProjectRow, [number]>("SELECT * FROM projects WHERE id = ?").get(id);
  if (!row) throw notFound(ErrorCode.projectNotFound, "The project");
  if (row.owner_id !== userId) throw forbidden();
  return row;
}

/** A view of an owned project; the view must belong to that project or it is 404. */
export function loadOwnedView(db: Database, userId: number, projectId: number, viewId: number): ViewRow {
  loadOwnedProject(db, userId, projectId);
  const view = db
    .query<ViewRow, [number, number]>("SELECT * FROM project_views WHERE id = ? AND project_id = ?")
    .get(viewId, projectId);
  if (!view) throw notFound(ErrorCode.viewNotFound, "The project view");
  return view;
}

export function listViews(db: Database, projectId: number): ViewRow[] {
  return db
    .query<ViewRow, [number]>("SELECT * FROM project_views WHERE project_id = ? ORDER BY position, id")
    .all(projectId);
}

export function kanbanView(db: Database, projectId: number): ViewRow | null {
  return db
    .query<ViewRow, [number]>(
      "SELECT * FROM project_views WHERE project_id = ? AND view_kind = 'kanban' ORDER BY position, id LIMIT 1",
    )
    .get(projectId);
}

export function projectJson(db: Database, row: ProjectRow) {
  const { owner_id, ...rest } = row;
  return { ...rest, is_archived: row.is_archived === 1, owner: getUser(db, owner_id), views: listViews(db, row.id) };
}

export function listProjects(
  db: Database,
  userId: number,
  opts: { s: string; archived: boolean; page: Page },
): { items: ProjectRow[]; total: number } {
  const where = "owner_id = ? AND title LIKE ? ESCAPE '\\' AND (? OR is_archived = 0)";
  const like = `%${opts.s.replace(/[\\%_]/g, (m) => `\\${m}`)}%`;
  const params: [number, string, number] = [userId, like, opts.archived ? 1 : 0];
  const total =
    db
      .query<{ n: number }, [number, string, number]>(`SELECT COUNT(*) AS n FROM projects WHERE ${where}`)
      .get(...params)?.n ?? 0;
  const items = db
    .query<ProjectRow, [number, string, number, number, number]>(
      `SELECT * FROM projects WHERE ${where} ORDER BY position, id LIMIT ? OFFSET ?`,
    )
    .all(...params, opts.page.limit, opts.page.offset);
  return { items, total };
}

function checkParent(db: Database, userId: number, parentId: number | undefined, selfId?: number): void {
  if (!parentId) return;
  loadOwnedProject(db, userId, parentId);
  // Walk up to reject cycles (a project cannot become its own ancestor).
  let cur: number = parentId;
  while (cur) {
    if (cur === selfId) throw badRequest("A project cannot be its own ancestor.");
    cur =
      db.query<{ p: number }, [number]>("SELECT parent_project_id AS p FROM projects WHERE id = ?").get(cur)?.p ?? 0;
  }
}

const DEFAULT_VIEWS: [string, string][] = [
  ["List", "list"],
  ["Gantt", "gantt"],
  ["Table", "table"],
  ["Kanban", "kanban"],
];
const DEFAULT_BUCKETS = ["To-Do", "Doing", "Done"];

export function createProject(db: Database, userId: number, input: ProjectInput & { title: string }): ProjectRow {
  checkParent(db, userId, input.parent_project_id);
  return db
    .transaction(() => {
      const ts = now();
      const row = db
        .query<ProjectRow, [string, string, string, string, number, number, number, string, string]>(
          `INSERT INTO projects (title, description, identifier, hex_color, is_archived, parent_project_id, owner_id, created, updated)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING *`,
        )
        .get(
          input.title,
          input.description ?? "",
          input.identifier ?? "",
          input.hex_color ?? "",
          input.is_archived ? 1 : 0,
          input.parent_project_id ?? 0,
          userId,
          ts,
          ts,
        );
      if (!row) throw new Error("project insert returned no row");
      const position = input.position ?? row.id;
      db.run("UPDATE projects SET position = ? WHERE id = ?", [position, row.id]);
      DEFAULT_VIEWS.forEach(([title, kind], i) => {
        const viewId = Number(
          db.run(
            `INSERT INTO project_views (project_id, title, view_kind, position, bucket_configuration_mode, created, updated)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
            [row.id, title, kind, i + 1, kind === "kanban" ? "manual" : "none", ts, ts],
          ).lastInsertRowid,
        );
        if (kind !== "kanban") return;
        const ids = DEFAULT_BUCKETS.map((b, j) =>
          Number(
            db.run(
              `INSERT INTO buckets (project_view_id, title, position, created_by, created, updated) VALUES (?, ?, ?, ?, ?, ?)`,
              [viewId, b, j + 1, userId, ts, ts],
            ).lastInsertRowid,
          ),
        );
        db.run("UPDATE project_views SET default_bucket_id = ?, done_bucket_id = ? WHERE id = ?", [
          ids[0] ?? 0,
          ids[2] ?? 0,
          viewId,
        ]);
      });
      return { ...row, position };
    })
    .immediate();
}

export function updateProject(db: Database, userId: number, id: number, input: ProjectInput): ProjectRow {
  const cur = loadOwnedProject(db, userId, id);
  checkParent(db, userId, input.parent_project_id, id);
  const next = {
    title: input.title ?? cur.title,
    description: input.description ?? cur.description,
    identifier: input.identifier ?? cur.identifier,
    hex_color: input.hex_color ?? cur.hex_color,
    is_archived: input.is_archived === undefined ? cur.is_archived : input.is_archived ? 1 : 0,
    parent_project_id: input.parent_project_id ?? cur.parent_project_id,
    position: input.position ?? cur.position,
  };
  db.run(
    `UPDATE projects SET title = ?, description = ?, identifier = ?, hex_color = ?, is_archived = ?,
     parent_project_id = ?, position = ?, updated = ? WHERE id = ?`,
    [
      next.title,
      next.description,
      next.identifier,
      next.hex_color,
      next.is_archived,
      next.parent_project_id,
      next.position,
      now(),
      id,
    ],
  );
  return loadOwnedProject(db, userId, id);
}

/** Deletes the project and its child projects; views, buckets and tasks go via ON DELETE CASCADE. */
export function deleteProject(db: Database, userId: number, id: number): void {
  loadOwnedProject(db, userId, id);
  db.transaction(() => {
    const ids = db
      .query<{ id: number }, [number]>(
        `WITH RECURSIVE tree(id) AS (SELECT ? UNION ALL SELECT p.id FROM projects p JOIN tree t ON p.parent_project_id = t.id)
         SELECT id FROM tree`,
      )
      .all(id);
    for (const r of ids) db.run("DELETE FROM projects WHERE id = ?", [r.id]);
  }).immediate();
}
