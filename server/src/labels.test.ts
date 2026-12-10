import { describe, expect, test } from "bun:test";
import { type Json, login, setup } from "./testkit";

async function world() {
  const s = setup();
  const alice = await login(s.call, "alice");
  const bob = await login(s.call, "bob");
  const project = (await s.call("PUT", "/projects", alice, { title: "Home" })).body;
  const task = (await s.call("PUT", `/projects/${project.id}/tasks`, alice, { title: "t" })).body;
  const label = async (token: string, title: string) => (await s.call("PUT", "/labels", token, { title })).body;
  const taskLabels = async (id: number) =>
    (await s.call("GET", `/tasks/${id}`, alice)).body.labels.map((l: Json) => l.title);
  return { ...s, alice, bob, project, task, label, taskLabels };
}

describe("T6 labels", () => {
  // AC16: create 201 with the documented label shape.
  test("PUT /labels creates a label", async () => {
    const { call, alice } = await world();
    const res = await call("PUT", "/labels", alice, { title: "urgent", hex_color: "e8445a", description: "d" });
    expect(res.status, `create expected 201, got ${res.status} ${JSON.stringify(res.body)}`).toBe(201);
    for (const k of ["id", "title", "description", "hex_color", "created_by", "created", "updated"])
      expect(res.body, `label missing ${k}`).toHaveProperty(k);
    expect(res.body.created_by.username, "created_by is the user object").toBe("alice");
    expect(res.body.created_by, "created_by must not leak password").not.toHaveProperty("password");
    const empty = await call("PUT", "/labels", alice, { title: "" });
    expect(empty.status, `empty title expected 400, got ${empty.status}`).toBe(400);
  });

  // AC16: update via PUT /labels/{id} (200), delete (200), and GET /labels only lists own labels.
  test("update, delete, and list own labels", async () => {
    const { call, alice, bob, label } = await world();
    const l = await label(alice, "home");
    await label(alice, "work");
    await label(bob, "bob-only");
    const upd = await call("PUT", `/labels/${l.id}`, alice, { title: "house" });
    expect(upd.status, `update expected 200, got ${upd.status}`).toBe(200);
    expect(upd.body.title, "title updated").toBe("house");
    const list = await call("GET", "/labels", alice);
    expect(list.status, `list expected 200, got ${list.status}`).toBe(200);
    expect(list.body.map((x: Json) => x.title).sort(), "only alice's labels").toEqual(["house", "work"]);
    expect(list.headers.get("x-pagination-result-count"), "result count header").toBe("2");
    const s = await call("GET", "/labels?s=wor", alice);
    expect(
      s.body.map((x: Json) => x.title),
      "s filter",
    ).toEqual(["work"]);
    const del = await call("DELETE", `/labels/${l.id}`, alice);
    expect(del.status, `delete expected 200, got ${del.status}`).toBe(200);
    expect(del.body, "delete message").toEqual({ message: "Successfully deleted." });
    expect((await call("GET", `/labels/${l.id}`, alice)).status, "deleted label is 404").toBe(404);
  });

  // AC17: attach, detach and bulk-replace are reflected in GET /tasks/{id}.labels; duplicates are 400.
  test("task labels attach, duplicate, detach, bulk", async () => {
    const { call, alice, task, label, taskLabels } = await world();
    const a = await label(alice, "a");
    const b = await label(alice, "b");
    const c = await label(alice, "c");
    const put = await call("PUT", `/tasks/${task.id}/labels`, alice, { label_id: a.id });
    expect(put.status, `attach expected 201, got ${put.status} ${JSON.stringify(put.body)}`).toBe(201);
    expect(put.body.label_id, "attach echoes label_id").toBe(a.id);
    expect(await taskLabels(task.id), "label attached").toEqual(["a"]);
    const dup = await call("PUT", `/tasks/${task.id}/labels`, alice, { label_id: a.id });
    expect(dup.status, `duplicate expected 400, got ${dup.status}`).toBe(400);
    expect(dup.body.code, `duplicate code expected 8001: ${JSON.stringify(dup.body)}`).toBe(8001);
    const listed = await call("GET", `/tasks/${task.id}/labels`, alice);
    expect(
      listed.body.map((l: Json) => l.title),
      "GET /tasks/{id}/labels",
    ).toEqual(["a"]);
    const del = await call("DELETE", `/tasks/${task.id}/labels/${a.id}`, alice);
    expect(del.status, `detach expected 200, got ${del.status}`).toBe(200);
    expect(await taskLabels(task.id), "label detached").toEqual([]);
    const again = await call("DELETE", `/tasks/${task.id}/labels/${a.id}`, alice);
    expect(again.status, `detaching a non-attached label expected 404, got ${again.status}`).toBe(404);
    await call("PUT", `/tasks/${task.id}/labels`, alice, { label_id: a.id });
    const bulk = await call("POST", `/tasks/${task.id}/labels/bulk`, alice, { labels: [{ id: b.id }, { id: c.id }] });
    expect(bulk.status, `bulk expected 201, got ${bulk.status} ${JSON.stringify(bulk.body)}`).toBe(201);
    expect(
      bulk.body.labels.map((l: Json) => l.title),
      "bulk response",
    ).toEqual(["b", "c"]);
    expect(await taskLabels(task.id), "bulk replaced labels").toEqual(["b", "c"]);
    await call("POST", `/tasks/${task.id}/labels/bulk`, alice, { labels: [] });
    expect(await taskLabels(task.id), "empty bulk clears labels").toEqual([]);
  });

  // Deleting a label detaches it from tasks (no dangling label on the task JSON).
  test("deleting a label detaches it from tasks", async () => {
    const { call, alice, task, label, taskLabels } = await world();
    const a = await label(alice, "a");
    await call("PUT", `/tasks/${task.id}/labels`, alice, { label_id: a.id });
    await call("DELETE", `/labels/${a.id}`, alice);
    expect(await taskLabels(task.id), "label gone from task").toEqual([]);
  });

  // AC8: another user cannot read/update/delete a label or use it, nor touch labels of a foreign task.
  test("other user's labels are 403 and unchanged", async () => {
    const { call, alice, bob, task, label, taskLabels } = await world();
    const a = await label(alice, "secret");
    const bp = (await call("PUT", "/projects", bob, { title: "B" })).body;
    const bt = (await call("PUT", `/projects/${bp.id}/tasks`, bob, { title: "bt" })).body;
    const bl = await label(bob, "bobs");
    const rs = {
      get: await call("GET", `/labels/${a.id}`, bob),
      update: await call("PUT", `/labels/${a.id}`, bob, { title: "pwned" }),
      delete: await call("DELETE", `/labels/${a.id}`, bob),
      attachForeignLabel: await call("PUT", `/tasks/${bt.id}/labels`, bob, { label_id: a.id }),
      bulkForeignLabel: await call("POST", `/tasks/${bt.id}/labels/bulk`, bob, { labels: [{ id: a.id }] }),
      attachToForeignTask: await call("PUT", `/tasks/${task.id}/labels`, bob, { label_id: bl.id }),
      listForeignTask: await call("GET", `/tasks/${task.id}/labels`, bob),
      detachForeignTask: await call("DELETE", `/tasks/${task.id}/labels/${a.id}`, bob),
    };
    for (const [n, r] of Object.entries(rs))
      expect(r.status, `${n} by other user expected 403, got ${r.status}`).toBe(403);
    expect((await call("GET", `/labels/${a.id}`, alice)).body.title, "label unchanged").toBe("secret");
    expect(await taskLabels(task.id), "alice's task untouched").toEqual([]);
    expect((await call("GET", `/tasks/${bt.id}`, bob)).body.labels, "bob's task got no foreign label").toEqual([]);
    expect((await call("GET", "/labels/99999", alice)).status, "unknown label is 404").toBe(404);
  });
});
