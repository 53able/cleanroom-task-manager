import type { Database } from "bun:sqlite";
import { Hono } from "hono";
import type { AppEnv } from "../app";
import {
  deleted,
  ErrorCode,
  idParam,
  optBool,
  optInt,
  optNumber,
  optString,
  parsePage,
  readBody,
  requireTitle,
  setPageHeaders,
} from "../http";
import {
  createProject,
  deleteProject,
  listProjects,
  listViews,
  loadOwnedProject,
  type ProjectInput,
  projectJson,
  updateProject,
} from "../repo/projects";

function projectInput(body: Record<string, unknown>): ProjectInput {
  return {
    title: optString(body, "title"),
    description: optString(body, "description", 100_000),
    identifier: optString(body, "identifier", 10),
    hex_color: optString(body, "hex_color", 7),
    is_archived: optBool(body, "is_archived"),
    parent_project_id: optInt(body, "parent_project_id", 0, Number.MAX_SAFE_INTEGER),
    position: optNumber(body, "position", -Number.MAX_VALUE, Number.MAX_VALUE),
  };
}

const pid = (c: Parameters<typeof idParam>[0]) => idParam(c, "id", ErrorCode.projectNotFound, "The project");

export function projectRoutes(db: Database) {
  const r = new Hono<AppEnv>();

  r.get("/projects", (c) => {
    const page = parsePage(c);
    const { items, total } = listProjects(db, c.var.userId, {
      s: c.req.query("s") ?? "",
      archived: c.req.query("is_archived") === "true",
      page,
    });
    setPageHeaders(c, page, total, items.length);
    return c.json(items.map((p) => projectJson(db, p)));
  });

  r.put("/projects", async (c) => {
    const input = projectInput(await readBody(c));
    const row = createProject(db, c.var.userId, { ...input, title: requireTitle(input.title) });
    return c.json(projectJson(db, row), 201);
  });

  r.get("/projects/:id", (c) => c.json(projectJson(db, loadOwnedProject(db, c.var.userId, pid(c)))));

  r.post("/projects/:id", async (c) => {
    const id = pid(c);
    loadOwnedProject(db, c.var.userId, id);
    const input = projectInput(await readBody(c));
    if (input.title !== undefined) input.title = requireTitle(input.title);
    return c.json(projectJson(db, updateProject(db, c.var.userId, id, input)));
  });

  r.delete("/projects/:id", (c) => {
    deleteProject(db, c.var.userId, pid(c));
    return c.json(deleted);
  });

  r.get("/projects/:id/views", (c) => {
    const p = loadOwnedProject(db, c.var.userId, pid(c));
    return c.json(listViews(db, p.id));
  });

  return r;
}
