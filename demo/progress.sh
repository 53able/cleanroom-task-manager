#!/usr/bin/env bash
# Update the progress board and, if a board recording session is active, drop a caption mark.
# Usage: demo/progress.sh <phase|-> "<event text>" [--check]
set -euo pipefail
cd "$(dirname "$0")/.."
phase="$1"; text="$2"; shift 2
args=(--event "$text")
[[ "$phase" != "-" ]] && args+=(--phase "$phase")
[[ "${1:-}" == "--check" ]] && args+=(--check)
bun demo/board/update.ts "${args[@]}"
if [[ -f demo/.current-session ]]; then
  proj="$(cat demo/.current-session)"
  cap="$(TEXT="$text" bun -e 'const t=process.env.TEXT??"";process.stdout.write([...t].slice(0,40).join(""))')"
  bun ~/.agents/skills/headless-demo-recorder/scripts/cli.ts session act "$proj" \
    "$(jq -nc --arg c "$cap" '{action:"mark",caption:$c,waitMs:3000}')" >/dev/null 2>&1 || echo "mark failed" >&2
fi
