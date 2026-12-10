import { describe, expect, test } from "bun:test";
import { type Json, login, setup } from "./testkit";

async function twoUsers() {
  const s = setup();
  return { ...s, alice: await login(s.call, "alice"), bob: await login(s.call, "bob") };
}

describe("T3 projects and views", () => {
  // AC5: creating a project returns 201 and auto-creates the 4 default views.
  test("PUT /projects creates project with 4 views", async () => {
    const { call, alice } = await twoUsers();
    const res = await call("PUT", "/projects", alice, { title: "Home" });
    expect(res.status, `create expected 201, got ${res.status} ${JSON.stringify(res.body)}`).toBe(201);
    for (const k of [
      "id",
      "title",
      "description",
      "identifier",
      "hex_color",
      "is_archived",
      "parent_project_id",
      "position",
      "owner",
      "created",
      "updated",
      "views",
    ])
      expect(res.body, `project missing ${k}`).toHaveProperty(k);
    expect(res.body.owner.username, `owner mismatch: ${JSON.stringify(res.body.owner)}`).toBe("alice");
    expect(res.body.owner, "owner must not leak password").not.toHaveProperty("password");
    const kinds = res.body.views.map((v: Json) => v.view_kind);
    expect(kinds, `view kinds mismatch: ${JSON.stringify(kinds)}`).toEqual(["list", "gantt", "table", "kanban"]);
    const titles = res.body.views.map((v: Json) => v.title);
    expect(titles, `view titles mismatch: ${JSON.stringify(titles)}`).toEqual(["List", "Gantt", "Table", "Kanban"]);
  });

  // Spec: the kanban view gets To-Do/Doing/Done with default=To-Do and done=Done.
  test("kanban view has default and done buckets", async () => {
    const { call, alice, db } = await twoUsers();
    const p = (await call("PUT", "/projects", alice, { title: "Home" })).body;
    const kanban = p.views.find((v: Json) => v.view_kind === "kanban");
    for (const k of [
      "id",
      "project_id",
      "title",
      "view_kind",
      "position",
      "bucket_configuration_mode",
      "default_bucket_id",
      "done_bucket_id",
      "created",
      "updated",
    ])
      expect(kanban, `view missing ${k}`).toHaveProperty(k);
    // Bucket routes arrive in T5; read the rows directly to check what project creation wrote.
    const rows = db
      .query<{ id: number; title: string }, [number]>(
        "SELECT id, title FROM buckets WHERE project_view_id = ? ORDER BY position, id",
      )
      .all(kanban.id);
    const byTitle = Object.fromEntries(rows.map((b) => [b.title, b.id]));
    expect(Object.keys(byTitle), `bucket titles: ${JSON.stringify(rows)}`).toEqual(["To-Do", "Doing", "Done"]);
    expect(kanban.default_bucket_id, "default bucket should be To-Do").toBe(byTitle["To-Do"]);
    expect(kanban.done_bucket_id, "done bucket should be Done").toBe(byTitle.Done);
  });

  // AC5: GET /projects/{id}/views lists the same 4 views.
  test("GET /projects/{id}/views", async () => {
    const { call, alice } = await twoUsers();
    const p = (await call("PUT", "/projects", alice, { title: "Home" })).body;
    const res = await call("GET", `/projects/${p.id}/views`, alice);
    expect(res.status, `views expected 200, got ${res.status}`).toBe(200);
    expect(res.body.length, `views count expected 4, got ${res.body.length}`).toBe(4);
  });

  // AC11-like validation for projects: empty title is rejected.
  test("empty title is 400", async () => {
    const { call, alice } = await twoUsers();
    const res = await call("PUT", "/projects", alice, { title: "  " });
    expect(res.status, `empty title expected 400, got ${res.status}`).toBe(400);
  });

  // AC6: list is scoped to the caller, searchable with s, and paginated with headers.
  test("GET /projects lists own projects with search and paging headers", async () => {
    const { call, alice, bob } = await twoUsers();
    for (const t of ["Work", "Home", "Homework"]) await call("PUT", "/projects", alice, { title: t });
    await call("PUT", "/projects", bob, { title: "Bob Home" });
    const all = await call("GET", "/projects", alice);
    expect(all.status, `list expected 200, got ${all.status}`).toBe(200);
    expect(all.body.map((p: Json) => p.title).sort(), "alice sees only her projects").toEqual([
      "Home",
      "Homework",
      "Work",
    ]);
    const s = await call("GET", "/projects?s=home", alice);
    expect(s.body.map((p: Json) => p.title).sort(), "s filters by title substring (case-insensitive)").toEqual([
      "Home",
      "Homework",
    ]);
    const paged = await call("GET", "/projects?per_page=2&page=2", alice);
    expect(paged.body.length, `page 2 of 2-per-page expected 1 item, got ${paged.body.length}`).toBe(1);
    expect(paged.headers.get("x-pagination-total-pages"), "total pages header").toBe("2");
    expect(paged.headers.get("x-pagination-result-count"), "result count header").toBe("1");
  });

  // AC7: update and delete; deleted project is 404 afterwards.
  test("POST updates, DELETE removes then GET is 404", async () => {
    const { call, alice } = await twoUsers();
    const p = (await call("PUT", "/projects", alice, { title: "Old" })).body;
    const upd = await call("POST", `/projects/${p.id}`, alice, { title: "New", description: "d" });
    expect(upd.status, `update expected 200, got ${upd.status}`).toBe(200);
    expect(upd.body.title, "title updated").toBe("New");
    expect(upd.body.description, "description updated").toBe("d");
    const got = await call("GET", `/projects/${p.id}`, alice);
    expect(got.body.title, "GET reflects update").toBe("New");
    const del = await call("DELETE", `/projects/${p.id}`, alice);
    expect(del.status, `delete expected 200, got ${del.status}`).toBe(200);
    expect(del.body, "delete message").toEqual({ message: "Successfully deleted." });
    const after = await call("GET", `/projects/${p.id}`, alice);
    expect(after.status, `GET after delete expected 404, got ${after.status}`).toBe(404);
  });

  // AC8: another user's project is 403 for read/update/delete and stays unchanged; unknown id is 404.
  test("other user's project is 403 and unchanged", async () => {
    const { call, alice, bob } = await twoUsers();
    const p = (await call("PUT", "/projects", alice, { title: "Secret" })).body;
    const r1 = await call("GET", `/projects/${p.id}`, bob);
    const r2 = await call("POST", `/projects/${p.id}`, bob, { title: "pwned" });
    const r3 = await call("DELETE", `/projects/${p.id}`, bob);
    const r4 = await call("GET", `/projects/${p.id}/views`, bob);
    for (const [name, r] of Object.entries({ get: r1, update: r2, delete: r3, views: r4 }))
      expect(r.status, `${name} by other user expected 403, got ${r.status}`).toBe(403);
    const still = await call("GET", `/projects/${p.id}`, alice);
    expect(still.body.title, "project unchanged after foreign attempts").toBe("Secret");
    const missing = await call("GET", "/projects/99999", alice);
    expect(missing.status, `unknown project expected 404, got ${missing.status}`).toBe(404);
  });

  // parent_project_id must not point at someone else's project.
  test("parent_project_id of another user is 403", async () => {
    const { call, alice, bob } = await twoUsers();
    const p = (await call("PUT", "/projects", alice, { title: "A" })).body;
    const res = await call("PUT", "/projects", bob, { title: "B", parent_project_id: p.id });
    expect(res.status, `foreign parent expected 403, got ${res.status}`).toBe(403);
  });
});
