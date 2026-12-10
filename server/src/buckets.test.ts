import { describe, expect, test } from "bun:test";
import { type Json, login, setup } from "./testkit";

async function world() {
  const s = setup();
  const alice = await login(s.call, "alice");
  const bob = await login(s.call, "bob");
  const project = (await s.call("PUT", "/projects", alice, { title: "Home" })).body;
  const kanban = project.views.find((v: Json) => v.view_kind === "kanban");
  const listView = project.views.find((v: Json) => v.view_kind === "list");
  const base = `/projects/${project.id}/views/${kanban.id}/buckets`;
  const buckets = async (): Promise<Json[]> => (await s.call("GET", base, alice)).body;
  const byTitle = async (t: string) => (await buckets()).find((b) => b.title === t);
  const view = async () =>
    (await s.call("GET", `/projects/${project.id}/views`, alice)).body.find((v: Json) => v.view_kind === "kanban");
  const task = async (title: string, extra: object = {}) =>
    (await s.call("PUT", `/projects/${project.id}/tasks`, alice, { title, ...extra })).body;
  const getTask = async (id: number) => (await s.call("GET", `/tasks/${id}`, alice)).body;
  return { ...s, alice, bob, project, kanban, listView, base, buckets, byTitle, view, task, getTask };
}

describe("T5 buckets and done sync", () => {
  // AC14: list buckets in order with tasks and count.
  test("GET buckets lists To-Do/Doing/Done with tasks", async () => {
    const { call, alice, base, task } = await world();
    await task("a");
    const res = await call("GET", base, alice);
    expect(res.status, `list expected 200, got ${res.status}`).toBe(200);
    expect(
      res.body.map((b: Json) => b.title),
      "bucket order",
    ).toEqual(["To-Do", "Doing", "Done"]);
    expect(res.body[0].count, `To-Do count expected 1: ${JSON.stringify(res.body[0])}`).toBe(1);
  });

  // AC14: create (201) and rename (200) a bucket.
  test("PUT creates and POST renames a bucket", async () => {
    const { call, alice, base, buckets } = await world();
    const created = await call("PUT", base, alice, { title: "Review" });
    expect(created.status, `create expected 201, got ${created.status} ${JSON.stringify(created.body)}`).toBe(201);
    expect(created.body.title, "created title").toBe("Review");
    expect(
      (await buckets()).map((b) => b.title),
      "new bucket appended last",
    ).toEqual(["To-Do", "Doing", "Done", "Review"]);
    const renamed = await call("POST", `${base}/${created.body.id}`, alice, { title: "QA" });
    expect(renamed.status, `rename expected 200, got ${renamed.status}`).toBe(200);
    expect(renamed.body.title, "renamed title").toBe("QA");
    const empty = await call("PUT", base, alice, { title: "" });
    expect(empty.status, `empty bucket title expected 400, got ${empty.status}`).toBe(400);
  });

  // AC14: deleting a bucket moves its tasks to the default bucket.
  test("DELETE bucket moves tasks to default bucket", async () => {
    const { call, alice, base, byTitle, task, getTask, kanban } = await world();
    const doing = await byTitle("Doing");
    const t = await task("t");
    await call("POST", `${base}/${doing.id}/tasks`, alice, { task_id: t.id });
    expect((await getTask(t.id)).bucket_id, "task moved into Doing first").toBe(doing.id);
    const del = await call("DELETE", `${base}/${doing.id}`, alice);
    expect(del.status, `delete expected 200, got ${del.status} ${JSON.stringify(del.body)}`).toBe(200);
    expect((await getTask(t.id)).bucket_id, "task moved to default bucket").toBe(kanban.default_bucket_id);
  });

  // Deleting the default bucket promotes the leftmost remaining bucket to default.
  test("DELETE default bucket picks leftmost remaining as new default", async () => {
    const { call, alice, base, byTitle, task, getTask, view } = await world();
    const todo = await byTitle("To-Do");
    const doing = await byTitle("Doing");
    const t = await task("t");
    const del = await call("DELETE", `${base}/${todo.id}`, alice);
    expect(del.status, `delete default expected 200, got ${del.status}`).toBe(200);
    expect((await view()).default_bucket_id, "Doing becomes default").toBe(doing.id);
    expect((await getTask(t.id)).bucket_id, "task follows to new default").toBe(doing.id);
  });

  // AC14: the last bucket cannot be deleted.
  test("DELETE last bucket is 400", async () => {
    const { call, alice, base, buckets } = await world();
    const [a, b, c] = await buckets();
    await call("DELETE", `${base}/${a?.id}`, alice);
    await call("DELETE", `${base}/${b?.id}`, alice);
    const last = await call("DELETE", `${base}/${c?.id}`, alice);
    expect(last.status, `last bucket delete expected 400, got ${last.status}`).toBe(400);
    expect(last.body.code, `last bucket code expected 10005: ${JSON.stringify(last.body)}`).toBe(10005);
    expect((await buckets()).length, "one bucket remains").toBe(1);
  });

  // AC15: moving into the done bucket marks done; moving out marks undone.
  test("move to/from done bucket syncs done", async () => {
    const { call, alice, base, byTitle, task } = await world();
    const done = await byTitle("Done");
    const doing = await byTitle("Doing");
    const t = await task("t");
    const r1 = await call("POST", `${base}/${done.id}/tasks`, alice, { task_id: t.id });
    expect(r1.status, `move expected 200, got ${r1.status} ${JSON.stringify(r1.body)}`).toBe(200);
    expect(r1.body.task.done, "moving into done bucket sets done=true").toBe(true);
    expect(r1.body.task.done_at, "done_at is set").not.toBe("0001-01-01T00:00:00Z");
    const r2 = await call("POST", `${base}/${doing.id}/tasks`, alice, { task_id: t.id });
    expect(r2.body.task.done, "moving out of done bucket sets done=false").toBe(false);
    expect(r2.body.task.bucket_id, "task is in Doing").toBe(doing.id);
  });

  // AC15: marking done moves to the done bucket; marking undone while in done bucket moves to default.
  test("POST /tasks done toggles bucket", async () => {
    const { call, alice, byTitle, task, kanban } = await world();
    const done = await byTitle("Done");
    const t = await task("t");
    const r1 = await call("POST", `/tasks/${t.id}`, alice, { done: true });
    expect(r1.body.bucket_id, "done=true moves to done bucket").toBe(done.id);
    const r2 = await call("POST", `/tasks/${t.id}`, alice, { done: false });
    expect(r2.body.bucket_id, "done=false moves back to default bucket").toBe(kanban.default_bucket_id);
    const r3 = await call("POST", `/tasks/${t.id}`, alice, { bucket_id: done.id });
    expect(r3.body.done, "bucket_id=done bucket via task update sets done").toBe(true);
    // Full-object clients resend unchanged bucket_id with a changed done flag: done must still drive the bucket.
    const r4 = await call("POST", `/tasks/${t.id}`, alice, { done: false, bucket_id: done.id });
    expect(r4.body.done, "done=false with unchanged bucket_id").toBe(false);
    expect(r4.body.bucket_id, "moved out of done bucket").toBe(kanban.default_bucket_id);
    const created = await task("born done", { done: true });
    expect(created.bucket_id, "task created done lands in done bucket").toBe(done.id);
  });

  // Deleting the done bucket clears done_bucket_id and its tasks become undone in the default bucket.
  test("DELETE done bucket un-dones its tasks", async () => {
    const { call, alice, base, byTitle, task, getTask, view, kanban } = await world();
    const done = await byTitle("Done");
    const t = await task("t", { done: true });
    await call("DELETE", `${base}/${done.id}`, alice);
    expect((await view()).done_bucket_id, "done_bucket_id cleared").toBe(0);
    const after = await getTask(t.id);
    expect(after.bucket_id, "moved to default").toBe(kanban.default_bucket_id);
    expect(after.done, "no longer done").toBe(false);
  });

  // Bucket ids must belong to the addressed view; a bucket of another view is 404, a non-kanban view is 400.
  test("bucket scoping errors", async () => {
    const { call, alice, base, project, listView, task } = await world();
    const p2 = (await call("PUT", "/projects", alice, { title: "P2" })).body;
    const k2 = p2.views.find((v: Json) => v.view_kind === "kanban");
    const otherBucket = k2.default_bucket_id;
    const r1 = await call("POST", `${base}/${otherBucket}`, alice, { title: "x" });
    expect(r1.status, `bucket from another view expected 404, got ${r1.status}`).toBe(404);
    const r2 = await call("PUT", `/projects/${project.id}/views/${listView.id}/buckets`, alice, { title: "x" });
    expect(r2.status, `bucket on list view expected 400, got ${r2.status}`).toBe(400);
    const t2 = (await call("PUT", `/projects/${p2.id}/tasks`, alice, { title: "p2 task" })).body;
    const own = await task("own");
    const kb = (await call("GET", base, alice)).body[1];
    const r3 = await call("POST", `${base}/${kb.id}/tasks`, alice, { task_id: t2.id });
    expect(r3.status, `moving a task of another project expected 400, got ${r3.status}`).toBe(400);
    const r4 = await call("POST", `/tasks/${own.id}`, alice, { bucket_id: otherBucket });
    expect(r4.status, `bucket_id of another project's view expected 400, got ${r4.status}`).toBe(400);
  });

  // AC8: another user cannot list/create/update/delete buckets or move tasks; nothing changes.
  test("other user's buckets are 403 and unchanged", async () => {
    const { call, bob, base, buckets, task, getTask } = await world();
    const [todo, doing] = await buckets();
    const t = await task("t");
    const rs = {
      list: await call("GET", base, bob),
      create: await call("PUT", base, bob, { title: "x" }),
      update: await call("POST", `${base}/${todo?.id}`, bob, { title: "pwned" }),
      delete: await call("DELETE", `${base}/${todo?.id}`, bob),
      move: await call("POST", `${base}/${doing?.id}/tasks`, bob, { task_id: t.id }),
    };
    for (const [n, r] of Object.entries(rs))
      expect(r.status, `${n} by other user expected 403, got ${r.status}`).toBe(403);
    expect(
      (await buckets()).map((b) => b.title),
      "buckets unchanged",
    ).toEqual(["To-Do", "Doing", "Done"]);
    expect((await getTask(t.id)).bucket_id, "task not moved").toBe(todo?.id);
    // Bob moving alice's task into his own bucket must also fail.
    const bp = (await call("PUT", "/projects", bob, { title: "B" })).body;
    const bk = bp.views.find((v: Json) => v.view_kind === "kanban");
    const steal = await call("POST", `/projects/${bp.id}/views/${bk.id}/buckets/${bk.default_bucket_id}/tasks`, bob, {
      task_id: t.id,
    });
    expect(steal.status, `moving a foreign task expected 403, got ${steal.status}`).toBe(403);
  });
  // [review-fix S1a] AC15 invariant: deleting the default bucket must never promote the done bucket to default,
  // otherwise tasks would land in the done bucket with done=false. Pick the leftmost non-done bucket instead.
  test("DELETE default bucket skips the done bucket when choosing the new default", async () => {
    const { call, alice, base, byTitle, task, getTask, view } = await world();
    const todo = await byTitle("To-Do");
    const doing = await byTitle("Doing");
    const done = await byTitle("Done");
    // Put Done leftmost so a naive "leftmost remaining" rule would choose it.
    await call("POST", `${base}/${done.id}`, alice, { position: 0 });
    const t = await task("t");
    const del = await call("DELETE", `${base}/${todo.id}`, alice);
    expect(del.status, `delete default expected 200, got ${del.status} ${JSON.stringify(del.body)}`).toBe(200);
    const v = await view();
    expect(v.default_bucket_id, `new default must be Doing (non-done), got ${v.default_bucket_id}`).toBe(doing.id);
    expect(v.done_bucket_id, "done bucket unchanged").toBe(done.id);
    const after = await getTask(t.id);
    expect(after.bucket_id, "task moved to Doing").toBe(doing.id);
    expect(after.done, "task outside the done bucket stays undone").toBe(false);
  });

  // [review-fix S1a] When only the done bucket remains it must become the default; done_bucket_id is cleared so
  // "in done bucket ⇔ done" no longer applies and moved tasks keep done=false consistently.
  test("DELETE leaving only the done bucket clears done_bucket_id", async () => {
    const { call, alice, base, byTitle, task, getTask, view } = await world();
    const todo = await byTitle("To-Do");
    const doing = await byTitle("Doing");
    const done = await byTitle("Done");
    await call("DELETE", `${base}/${doing.id}`, alice);
    const t = await task("t");
    const del = await call("DELETE", `${base}/${todo.id}`, alice);
    expect(del.status, `delete expected 200, got ${del.status} ${JSON.stringify(del.body)}`).toBe(200);
    const v = await view();
    expect(v.default_bucket_id, "the remaining bucket becomes default").toBe(done.id);
    expect(
      v.done_bucket_id,
      `done_bucket_id must be cleared when it would equal default, got ${v.done_bucket_id}`,
    ).toBe(0);
    const after = await getTask(t.id);
    expect(after.bucket_id, "task moved to the remaining bucket").toBe(done.id);
    expect(after.done, "no done bucket any more, task keeps done=false").toBe(false);
  });

  // [review-fix S1b] When the bucket changes, only the target bucket decides done; a conflicting `done` in the same
  // request must not leave a task done outside the done bucket (or undone inside it).
  test("bucket change ignores conflicting done flag", async () => {
    const { call, alice, byTitle, task } = await world();
    const doing = await byTitle("Doing");
    const done = await byTitle("Done");
    const t = await task("t");
    const r1 = await call("POST", `/tasks/${t.id}`, alice, { bucket_id: doing.id, done: true });
    expect(r1.status, `update expected 200, got ${r1.status}`).toBe(200);
    expect(r1.body.bucket_id, "moved to Doing").toBe(doing.id);
    expect(r1.body.done, "done=true must be ignored when moving into a non-done bucket").toBe(false);
    const r2 = await call("POST", `/tasks/${t.id}`, alice, { bucket_id: done.id, done: false });
    expect(r2.body.bucket_id, "moved to Done").toBe(done.id);
    expect(r2.body.done, "done=false must be ignored when moving into the done bucket").toBe(true);
    const created = await task("c", { bucket_id: doing.id, done: true });
    expect(created.bucket_id, "created in Doing").toBe(doing.id);
    expect(created.done, "created outside the done bucket must not be done").toBe(false);
  });
});
