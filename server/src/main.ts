import { resolve, sep } from "node:path";
import { createApp } from "./app";
import { openDb } from "./db";

const port = Number(process.env.PORT ?? 3456);
const db = openDb(process.env.TASK_MANAGER_DB ?? "./task-manager.db");
const jwtSecret = process.env.TASK_MANAGER_JWT_SECRET || crypto.randomUUID() + crypto.randomUUID();
const app = createApp(db, { jwtSecret });
const distDir = resolve(import.meta.dir, "../../web/dist");

async function serveStatic(pathname: string): Promise<Response> {
  let target = "";
  try {
    target = resolve(distDir, `.${decodeURIComponent(pathname)}`);
  } catch {
    // malformed percent-encoding: fall through to index.html
  }
  if (target.startsWith(distDir + sep)) {
    const file = Bun.file(target);
    if (await file.exists()) return new Response(file);
  }
  const index = Bun.file(resolve(distDir, "index.html"));
  if (await index.exists()) return new Response(index, { headers: { "Content-Type": "text/html; charset=utf-8" } });
  return new Response("web/dist not built. Run `bun run build`.", { status: 404 });
}

Bun.serve({
  port,
  fetch(req) {
    const { pathname } = new URL(req.url);
    if (pathname === "/api" || pathname.startsWith("/api/")) return app.fetch(req);
    return serveStatic(pathname);
  },
});
console.log(JSON.stringify({ msg: "listening", port }));
