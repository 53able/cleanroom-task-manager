import { describe, expect, test } from "bun:test";
import { type Json, login, setup } from "./testkit";

const ZERO = "0001-01-01T00:00:00Z";

async function world() {
  const s = setup();
  const alice = await login(s.call, "alice");
  const bob = await login(s.call, "bob");
  const project = (await s.call("PUT", "/projects", alice, { title: "Home" })).body;
  const view = (kind: string) => project.views.find((v: Json) => v.view_kind === kind);
  return { ...s, alice, bob, project, view };
}

describe("T4 tasks", () => {
  // AC9: create returns 201 with sequential index, identifier and the kanban default bucket.
  test("PUT /projects/{id}/tasks assigns index, identifier, default bucket", async () => {
    const { call, alice, project, view } = await world();
    const a = await call("PUT", `/projects/${project.id}/tasks`, alice, { title: "first" });
    const b = await call("PUT", `/projects/${project.id}/tasks`, alice, { title: "second" });
    expect(a.status, `create expected 201, got ${a.status} ${JSON.stringify(a.body)}`).toBe(201);
    for (const k of [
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
      "hex_color",
      "project_id",
      "index",
      "identifier",
      "bucket_id",
      "position",
      "labels",
      "created",
      "updated",
      "created_by",
    ])
      expect(a.body, `task missing ${k}`).toHaveProperty(k);
    expect([a.body.index, b.body.index], "indexes should be 1,2").toEqual([1, 2]);
    expect(b.body.identifier, `identifier expected #2, got ${b.body.identifier}`).toBe("#2");
    expect(a.body.bucket_id, "bucket_id should be kanban default bucket").toBe(view("kanban").default_bucket_id);
    expect(a.body.labels, "labels must be an empty array, never null").toEqual([]);
    expect(a.body.due_date, "unset due_date must be the zero date").toBe(ZERO);
    expect(a.body.done_at, "unset done_at must be the zero date").toBe(ZERO);
    expect(a.body.created_by.username, "created_by is the user object").toBe("alice");
    expect(a.body.created_by, "created_by must not leak password").not.toHaveProperty("password");
  });

  // AC10: update description/due_date/priority/done; done_at follows done.
  test("POST /tasks/{id} updates fields and done_at", async () => {
    const { call, alice, project } = await world();
    const t = (await call("PUT", `/projects/${project.id}/tasks`, alice, { title: "t" })).body;
    const upd = await call("POST", `/tasks/${t.id}`, alice, {
      description: "desc",
      due_date: "2026-12-24T10:00:00+09:00",
      priority: 3,
      done: true,
    });
    expect(upd.status, `update expected 200, got ${upd.status} ${JSON.stringify(upd.body)}`).toBe(200);
    expect(upd.body.description, "description").toBe("desc");
    expect(upd.body.due_date, "due_date normalized to UTC RFC3339").toBe("2026-12-24T01:00:00Z");
    expect(upd.body.priority, "priority").toBe(3);
    expect(upd.body.done, "done").toBe(true);
    expect(upd.body.done_at, `done_at should be set, got ${upd.body.done_at}`).not.toBe(ZERO);
    const undone = await call("POST", `/tasks/${t.id}`, alice, { done: false });
    expect(undone.body.done_at, "done_at resets to zero when undone").toBe(ZERO);
    const got = await call("GET", `/tasks/${t.id}`, alice);
    expect(got.body.description, "GET reflects update").toBe("desc");
    const cleared = await call("POST", `/tasks/${t.id}`, alice, { due_date: null });
    expect(cleared.body.due_date, "null clears due_date").toBe(ZERO);
  });

  // AC11: empty title and out-of-range priority are rejected on create and update.
  test("invalid title or priority is 400", async () => {
    const { call, alice, project } = await world();
    const r1 = await call("PUT", `/projects/${project.id}/tasks`, alice, { title: "" });
    const r2 = await call("PUT", `/projects/${project.id}/tasks`, alice, { title: "x", priority: 6 });
    const t = (await call("PUT", `/projects/${project.id}/tasks`, alice, { title: "ok" })).body;
    const r3 = await call("POST", `/tasks/${t.id}`, alice, { priority: -1 });
    const r4 = await call("POST", `/tasks/${t.id}`, alice, { title: "   " });
    for (const [n, r] of Object.entries({ emptyCreate: r1, prio6: r2, prioNeg: r3, emptyUpdate: r4 }))
      expect(r.status, `${n} expected 400, got ${r.status}`).toBe(400);
  });

  // AC12: /tasks spans all own projects, sorts by due_date (unset last), searches with s.
  test("GET /tasks sorts and searches across own projects", async () => {
    const { call, alice, bob, project } = await world();
    const p2 = (await call("PUT", "/projects", alice, { title: "Work" })).body;
    await call("PUT", `/projects/${project.id}/tasks`, alice, { title: "late", due_date: "2026-12-30T00:00:00Z" });
    await call("PUT", `/projects/${p2.id}/tasks`, alice, { title: "early", due_date: "2026-12-01T00:00:00Z" });
    await call("PUT", `/projects/${p2.id}/tasks`, alice, { title: "nodue" });
    const bp = (await call("PUT", "/projects", bob, { title: "B" })).body;
    await call("PUT", `/projects/${bp.id}/tasks`, bob, { title: "bob task" });
    const res = await call("GET", "/tasks?sort_by=due_date&order_by=asc", alice);
    expect(res.status, `GET /tasks expected 200, got ${res.status}`).toBe(200);
    expect(
      res.body.map((t: Json) => t.title),
      "sorted by due_date asc, unset last",
    ).toEqual(["early", "late", "nodue"]);
    const desc = await call("GET", "/tasks?sort_by=due_date&order_by=desc", alice);
    expect(desc.body[0].title, "desc puts latest first").toBe("late");
    const s = await call("GET", "/tasks?s=ear", alice);
    expect(
      s.body.map((t: Json) => t.title),
      "s filters by title",
    ).toEqual(["early"]);
    expect(s.headers.get("x-pagination-result-count"), "result count header").toBe("1");
  });

  // AC13: list view returns a task array; kanban view returns buckets each carrying tasks.
  test("view tasks: list → tasks, kanban → buckets with tasks", async () => {
    const { call, alice, project, view } = await world();
    await call("PUT", `/projects/${project.id}/tasks`, alice, { title: "a" });
    await call("PUT", `/projects/${project.id}/tasks`, alice, { title: "b" });
    const list = await call("GET", `/projects/${project.id}/views/${view("list").id}/tasks`, alice);
    expect(list.status, `list view expected 200, got ${list.status}`).toBe(200);
    expect(
      list.body.map((t: Json) => t.title),
      "list view returns tasks",
    ).toEqual(["a", "b"]);
    const kanban = await call("GET", `/projects/${project.id}/views/${view("kanban").id}/tasks`, alice);
    expect(kanban.status, `kanban view expected 200, got ${kanban.status}`).toBe(200);
    expect(
      kanban.body.map((b: Json) => b.title),
      "kanban view returns buckets",
    ).toEqual(["To-Do", "Doing", "Done"]);
    const todo = kanban.body[0];
    for (const k of [
      "id",
      "project_view_id",
      "title",
      "position",
      "limit",
      "count",
      "tasks",
      "created",
      "updated",
      "created_by",
    ])
      expect(todo, `bucket missing ${k}`).toHaveProperty(k);
    expect(
      todo.tasks.map((t: Json) => t.title),
      "To-Do holds the new tasks",
    ).toEqual(["a", "b"]);
    expect(todo.count, "count matches tasks").toBe(2);
    expect(kanban.body[1].tasks, "empty bucket has [] tasks").toEqual([]);
  });

  // AC23: 20 concurrent creates in one project get unique indexes 1..20.
  test("concurrent creates get unique sequential indexes", async () => {
    const { call, alice, project } = await world();
    const results = await Promise.all(
      Array.from({ length: 20 }, (_, i) => call("PUT", `/projects/${project.id}/tasks`, alice, { title: `t${i}` })),
    );
    const statuses = results.map((r) => r.status);
    expect(
      statuses.every((s) => s === 201),
      `all creates should be 201: ${statuses}`,
    ).toBe(true);
    const indexes = results.map((r) => r.body.index).sort((a: number, b: number) => a - b);
    expect(indexes, `indexes: ${indexes}`).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));
  });

  // AC7: tasks of a deleted project are no longer retrievable.
  test("deleting a project removes its tasks", async () => {
    const { call, alice, project } = await world();
    const t = (await call("PUT", `/projects/${project.id}/tasks`, alice, { title: "gone" })).body;
    await call("DELETE", `/projects/${project.id}`, alice);
    const res = await call("GET", `/tasks/${t.id}`, alice);
    expect(res.status, `task of deleted project expected 404, got ${res.status}`).toBe(404);
    const all = await call("GET", "/tasks", alice);
    expect(all.body, "GET /tasks no longer lists it").toEqual([]);
  });

  // AC8: another user cannot read/update/delete a task or create tasks in a foreign project.
  test("other user's task is 403 and unchanged", async () => {
    const { call, alice, bob, project, view } = await world();
    const t = (await call("PUT", `/projects/${project.id}/tasks`, alice, { title: "mine" })).body;
    const rs = {
      get: await call("GET", `/tasks/${t.id}`, bob),
      update: await call("POST", `/tasks/${t.id}`, bob, { title: "pwned" }),
      delete: await call("DELETE", `/tasks/${t.id}`, bob),
      create: await call("PUT", `/projects/${project.id}/tasks`, bob, { title: "intrude" }),
      viewTasks: await call("GET", `/projects/${project.id}/views/${view("list").id}/tasks`, bob),
    };
    for (const [n, r] of Object.entries(rs))
      expect(r.status, `${n} by other user expected 403, got ${r.status}`).toBe(403);
    const bp = (await call("PUT", "/projects", bob, { title: "B" })).body;
    const move = await call("POST", `/tasks/${t.id}`, alice, { project_id: bp.id });
    expect(move.status, `moving a task into a foreign project expected 403, got ${move.status}`).toBe(403);
    const still = await call("GET", `/tasks/${t.id}`, alice);
    expect(still.body.title, "task unchanged").toBe("mine");
    expect(still.body.project_id, "task stays in its project").toBe(project.id);
    const bobTasks = await call("GET", "/tasks", bob);
    expect(bobTasks.body, "bob sees none of alice's tasks").toEqual([]);
    expect((await call("GET", "/tasks/99999", alice)).status, "unknown task is 404").toBe(404);
  });

  // DELETE /tasks/{id} returns the standard message and the task is gone.
  test("DELETE /tasks/{id}", async () => {
    const { call, alice, project } = await world();
    const t = (await call("PUT", `/projects/${project.id}/tasks`, alice, { title: "x" })).body;
    const del = await call("DELETE", `/tasks/${t.id}`, alice);
    expect(del.status, `delete expected 200, got ${del.status}`).toBe(200);
    expect(del.body, "delete message").toEqual({ message: "Successfully deleted." });
    expect((await call("GET", `/tasks/${t.id}`, alice)).status, "deleted task is 404").toBe(404);
  });

  // Moving a task to another own project re-indexes it there and puts it in that project's default bucket.
  test("moving a task to another project re-indexes it", async () => {
    const { call, alice, project } = await world();
    const p2 = (await call("PUT", "/projects", alice, { title: "Other" })).body;
    await call("PUT", `/projects/${p2.id}/tasks`, alice, { title: "existing" });
    const t = (await call("PUT", `/projects/${project.id}/tasks`, alice, { title: "mover" })).body;
    const res = await call("POST", `/tasks/${t.id}`, alice, { project_id: p2.id });
    expect(res.status, `move expected 200, got ${res.status} ${JSON.stringify(res.body)}`).toBe(200);
    expect(res.body.project_id, "project changed").toBe(p2.id);
    expect(res.body.index, "re-indexed after existing task").toBe(2);
    const kanban = p2.views.find((v: Json) => v.view_kind === "kanban");
    expect(res.body.bucket_id, "bucket is target default bucket").toBe(kanban.default_bucket_id);
  });
});
