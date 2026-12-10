// Static server for the build-progress board that the demo recorder films.
const root = new URL(".", import.meta.url).pathname;
const port = Number(process.env.BOARD_PORT ?? 4100);
Bun.serve({
  port,
  async fetch(req) {
    const path = new URL(req.url).pathname;
    const file = Bun.file(root + (path === "/" ? "index.html" : path.slice(1)));
    if (!(await file.exists())) return new Response("not found", { status: 404 });
    return new Response(file, { headers: { "cache-control": "no-store" } });
  },
});
console.log(`board on http://localhost:${port}`);
