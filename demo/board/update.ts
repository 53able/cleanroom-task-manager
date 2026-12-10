// Updates the build-progress board data (progress.json) that index.html polls.
// Usage: bun demo/board/update.ts [--phase <id>] [--event "<text>"] [--check]

import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { $ } from "bun";

const dir = new URL(".", import.meta.url).pathname;
const repo = join(dir, "../..");
const statePath = join(dir, "state.json");

type Ev = { t: string; phase: string; text: string };
type State = {
  phase: string;
  events: Ev[];
  check?: { ok: boolean; pass: number; fail: number; at: string; tail: string[] };
};

const PHASES = [
  { id: "harness-setup", label: "harness-setup", desc: "AGENTS.md・検証の単一入口" },
  { id: "spec-interviewer", label: "spec-interviewer", desc: "質問で前提を確定し spec.md" },
  { id: "plan-and-decompose", label: "plan-and-decompose", desc: "plan.md と tasks.md" },
  { id: "task-executor-handoff", label: "task-executor-handoff", desc: "テスト先行で実装" },
  { id: "adversarial-review-gate", label: "adversarial-review-gate", desc: "別セッションで敵対的レビュー" },
  { id: "safe-release-and-sre", label: "safe-release-and-sre", desc: "リリース前チェック" },
  { id: "harness-learn-and-ops", label: "harness-learn-and-ops", desc: "教訓を harness に還元" },
];

const args = process.argv.slice(2);
const opt = (k: string) => {
  const i = args.indexOf(k);
  return i >= 0 ? args[i + 1] : undefined;
};

const state: State = existsSync(statePath)
  ? JSON.parse(readFileSync(statePath, "utf8"))
  : { phase: "harness-setup", events: [] };
const now = new Date().toISOString();
const phaseArg = opt("--phase");
const eventArg = opt("--event");
if (phaseArg) state.phase = phaseArg;
if (eventArg) state.events.push({ t: now, phase: state.phase, text: eventArg });

if (args.includes("--check")) {
  const r = await $`make check`.cwd(repo).nothrow().quiet();
  const out = (r.stdout.toString() + r.stderr.toString()).split("\n");
  const sum = (re: RegExp) => out.reduce((n, l) => n + Number(l.match(re)?.[1] ?? 0), 0);
  state.check = {
    ok: r.exitCode === 0,
    pass: sum(/^\s*(\d+) pass/),
    fail: sum(/^\s*(\d+) fail/),
    at: now,
    tail: out.filter((l) => l.trim()).slice(-8),
  };
}

function tasks() {
  const specs = join(repo, "specs");
  if (!existsSync(specs)) return [];
  const out: { id: string; title: string; done: boolean }[] = [];
  for (const d of readdirSync(specs).sort()) {
    const f = join(specs, d, "tasks.md");
    if (!existsSync(f)) continue;
    const lines = readFileSync(f, "utf8").split("\n");
    for (let i = 0; i < lines.length; i++) {
      const m = lines[i]?.match(/^## (T\d+): (.+)$/);
      if (!m?.[1] || !m[2]) continue;
      const done = /- \[x\] Status/i.test(lines[i + 1] ?? "");
      out.push({ id: m[1], title: m[2], done });
    }
  }
  return out;
}

function loc(sub: string) {
  let files = 0,
    lines = 0;
  const walk = (p: string) => {
    if (!existsSync(p)) return;
    for (const n of readdirSync(p)) {
      if (n === "node_modules" || n === "dist" || n.startsWith(".")) continue;
      const q = join(p, n);
      if (statSync(q).isDirectory()) walk(q);
      else if (/\.(ts|tsx|css|html|sql|md)$/.test(n)) {
        files++;
        lines += readFileSync(q, "utf8").split("\n").length;
      }
    }
  };
  walk(join(repo, sub));
  return { files, lines };
}

const commits = (await $`git log --pretty=format:%h%x09%s -n 10`.cwd(repo).nothrow().quiet()).stdout
  .toString()
  .split("\n")
  .filter(Boolean)
  .map((l) => {
    const [hash, ...rest] = l.split("\t");
    return { hash: hash ?? "", subject: rest.join("\t") };
  });

writeFileSync(statePath, JSON.stringify(state, null, 2));
writeFileSync(
  join(dir, "progress.json"),
  JSON.stringify(
    {
      updated: now,
      phases: PHASES,
      phase: state.phase,
      events: state.events.slice(-9),
      tasks: tasks(),
      check: state.check ?? null,
      commits,
      loc: { server: loc("server"), web: loc("web"), specs: loc("specs") },
    },
    null,
    2,
  ),
);
console.log(JSON.stringify({ ok: true, phase: state.phase }));
