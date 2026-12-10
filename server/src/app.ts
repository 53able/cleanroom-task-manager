import type { Database } from "bun:sqlite";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { requireAuth } from "./auth";
import { ApiError, ErrorCode } from "./http";
import { authRoutes } from "./routes/auth";
import { bucketRoutes } from "./routes/buckets";
import { labelRoutes } from "./routes/labels";
import { projectRoutes } from "./routes/projects";
import { taskRoutes } from "./routes/tasks";

export type AppEnv = { Variables: { userId: number } };
export type AppOptions = { jwtSecret?: string; log?: (line: string) => void };

export const VERSION = "0.1.0-cleanroom";

export function createApp(db: Database, opts: AppOptions = {}) {
  const log = opts.log ?? ((line: string) => console.log(line));
  const app = new Hono<AppEnv>();

  app.use("*", async (c, next) => {
    const start = performance.now();
    await next();
    const ms = Math.round((performance.now() - start) * 100) / 100;
    log(JSON.stringify({ method: c.req.method, path: c.req.path, status: c.res.status, ms }));
  });

  app.onError((err, c) => {
    if (err instanceof ApiError) return c.json({ code: err.code, message: err.message }, err.status);
    console.error(err);
    return c.json({ code: ErrorCode.internal, message: "Internal server error." }, 500);
  });
  app.notFound((c) => c.json({ code: ErrorCode.routeNotFound, message: "Not found." }, 404));

  const secret = opts.jwtSecret ?? crypto.randomUUID() + crypto.randomUUID();
  const api = new Hono<AppEnv>();
  const publicPaths = new Set(["/api/v1/health", "/api/v1/info", "/api/v1/register", "/api/v1/login"]);
  // Reject oversized bodies before auth and JSON parsing (cheap DoS guard).
  api.use(
    "*",
    bodyLimit({
      maxSize: 2 * 1024 * 1024,
      onError: (c) => c.json({ code: ErrorCode.bodyTooLarge, message: "Request body is too large." }, 413),
    }),
  );
  api.use("*", requireAuth(db, secret, publicPaths));
  api.get("/health", (c) => {
    db.query("SELECT 1").get();
    return c.json({ status: "ok" });
  });
  api.get("/info", (c) =>
    c.json({
      version: VERSION,
      frontend_url: "",
      motd: "",
      link_sharing_enabled: false,
      max_file_size: "0MB",
      registration_enabled: true,
      available_migrators: [],
      task_attachments_enabled: false,
      enabled_background_providers: [],
      totp_enabled: false,
      legal: { imprint_url: "", privacy_policy_url: "" },
      caldav_enabled: false,
      auth: { local: { enabled: true }, ldap: { enabled: false }, openid_connect: { enabled: false, providers: [] } },
      email_reminders_enabled: false,
      user_deletion_enabled: false,
      task_comments_enabled: false,
      demo_mode_enabled: false,
      webhooks_enabled: false,
      public_teams_enabled: false,
    }),
  );

  api.route("/", authRoutes(db, secret));
  api.route("/", projectRoutes(db));
  api.route("/", taskRoutes(db));
  api.route("/", bucketRoutes(db));
  api.route("/", labelRoutes(db));

  app.route("/api/v1", api);
  return app;
}
