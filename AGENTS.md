# Vikunja clean-room

Vikunja（セルフホスト型 ToDo / プロジェクト管理）の公開仕様だけを根拠に、Bun + Hono + SQLite + React で再実装する。

## Commands
- Check（lint + 型 + テスト + web build）: `make check` — コミット前に必ずグリーンにする
- Test 1ファイル: `bun test server/src/<file>.test.ts`
- 起動: `bun run build && bun run start`（`http://localhost:3456`、API は `/api/v1`、DB は `TASK_MANAGER_DB` か既定 `./task-manager.db`）
- Web 開発: `bun run dev:server` と `bun run dev:web`（5173 → 3456 へ proxy）
- 進捗ボード更新: `demo/progress.sh <phase|-> "<出来事>" [--check]`

## Layout
- `server/src/` — API。ルートは `routes/*`、DB アクセスは `db.ts` と `repo/*` 経由のみ
- `web/src/` — React SPA。API 呼び出しは `web/src/api.ts` 経由のみ
- `specs/<NNN>-*/` — spec.md / plan.md / tasks.md / implementation_notes.md / HANDOFF-*.md

## Conventions
- API の形（パス・メソッド・JSON キー）は spec.md の API 節に合わせる。作成は PUT、更新は POST（本家の公開 API と互換にするため。REST の慣習に「直さない」）
- 日時は RFC3339 文字列、未設定は `"0001-01-01T00:00:00Z"`（本家クライアントが空日時をこの値で判定するため。null にしない）
- テストは実際の Hono app + インメモリ SQLite で通す（モックで DB 経路を迂回すると権限チェックの漏れを見逃すため）
- パスワードは `Bun.password`（argon2id）でハッシュする。自作ハッシュは使わない

## Boundaries
- Always: `make check` をグリーンにしてからコミット。1タスク1コミット
- Ask first: 依存パッケージの追加、DB スキーマの破壊的変更、spec.md の変更
- Never: go-vikunja のソースコード（GitHub の .go / .vue / .ts）を読まない・貼らない。根拠は docs/cleanroom.md の許可リストだけ（クリーンルームの前提が崩れるため。代わりに公開 API ドキュメントと観測可能な挙動を使う）
- Never: secrets や JWT 署名鍵をコミットしない（代わりに `TASK_MANAGER_JWT_SECRET` 環境変数。未設定時は起動ごとにランダム生成）

## Owners
- Spec / plan approver: リポジトリ利用者（このセッションの依頼者）
- High-risk reviewer（認証・migration）: 同上
- Escalation: このセッションのチャットで質問し、返答まで該当タスクを進めない

## When uncertain
推測で進めない。同等の2案がある、spec と既存挙動が矛盾する、不可逆な操作の前は停止して質問する。

## More
- docs/cleanroom.md（参照してよい情報源）, docs/glossary.md, docs/review-items.md
