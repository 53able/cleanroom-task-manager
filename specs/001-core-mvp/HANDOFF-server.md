# HANDOFF: server stream (T1–T6)

## Goal
spec.md の API 節を Bun + Hono 5 + bun:sqlite で実装し、AC1〜AC17・AC23〜AC25 のサーバ側を統合テストで固定する。

## Decisions (理由)
- `createApp(db, {jwtSecret, log})`: テストが実 app + インメモリ SQLite を叩けるように。log は注入式（AC24 をモックなしで検証するため）
- 所有者チェックは repo の `loadOwnedProject / loadOwnedView / loadOwnedKanbanView / loadOwnedBucket / loadOwnedTask / loadOwnedLabel` のみ。存在しない → 404、他人 → 403。全ルートが先にこれを呼んでから body を検証する
- マイグレーション: `schema_version` に適用済み件数を保存。`MIGRATIONS` は追加のみ（v1 users, v2 projects/views/buckets, v3 tasks, v4 labels）。DB の版が新しい場合は何もしない（旧バイナリで起動可）
- 削除は FK `ON DELETE CASCADE`（foreign_keys=ON）。プロジェクト削除は子プロジェクトも削除
- タスク更新は部分更新（body にあるキーだけ変える）。全体を送るクライアントでも動く
- done 同期: リクエストで bucket_id が変わればバケットだけが done を決める（同時に送られた done は無視）。変わらなければ done の変化がバケットを決める。既定バケットが done バケットになることはない（残りが done バケットだけなら done_bucket_id=0）
- タスクの bucket_id はタスク行に1列（MVP ではプロジェクトごとに kanban view が1つのため）
- 認証 middleware は /api/v1 全体に掛かる（health/info/register/login を除く）。トークン無しの未知ルートは 401

## Error codes (body `{code, message}`)
| HTTP | code | 意味 |
| --- | --- | --- |
| 400 | 2002 | 入力不正（JSON 不正、title 空、priority 範囲外、未知 sort_by、page が大きすぎる など） |
| 400 | 1001 / 1002 | username / email 重複 |
| 400 | 8001 | 同じラベルを二重付与 |
| 400 | 10005 | 最後のバケットは削除不可 |
| 401 | 11 | token 無し・不正・期限切れ |
| 403 | 3 | 他ユーザーの所有物 |
| 404 | 3001 / 3011 / 4002 / 6001 / 10001 | project / view / task / label / bucket が無い |
| 404 | 8002 | タスクに付いていないラベルの解除 |
| 404 | 404 | 未知ルート |
| 412 | 1011 | ログイン失敗（ユーザー不在・73 文字以上のパスワードも同じ） |
| 413 | 413 | リクエスト body が 2 MB 超 |

## API notes for web
- Status: PUT 作成は 201（projects, tasks, buckets, labels, task labels, labels/bulk）。register/login/更新/削除は 200。削除は `{"message":"Successfully deleted."}`
- `POST /projects/{id}/views/{view}/buckets/{bucket}/tasks` body `{task_id}` → 200 `{task_id, bucket_id, project_view_id, task}`（task は更新後の完全な Task）
- `GET .../views/{kanban}/tasks` と `GET .../buckets` はどちらも `tasks` と `count` 入りのバケット配列。list/gantt/table view は Task 配列（ページングヘッダ付き）
- `POST /tasks/{id}` で `bucket_id` を指定してもカンバン移動できる（done 同期あり）。`done:true` で done 列へ、done 列にある状態で `done:false` で既定列へ
- 日付は `null` か `""` か zero 値で未設定。入力は任意のタイムゾーン可、出力は UTC `Z`
- view: `view_kind` は "list"/"gantt"/"table"/"kanban"、`bucket_configuration_mode` は "manual"(kanban)/"none"
- `GET /tasks` は `sort_by`/`order_by`（複数可、`sort_by[]` も可）・`s`・`page`・`per_page`。既定は id 昇順。未設定日付は昇順で末尾
- `GET /projects` はアーカイブ済みも含めて返す（アーカイブ機能は Out of Scope。is_archived は保存のみ）

## Done
- T1〜T6 実装・コミット済み。`bun test server` 46 pass / 0 fail。`make check` グリーン（web の biome warning 3件は web 側）

## Next
- T11 結合時に web の実呼び出しと上記契約の差分を確認

## Open questions & risks
- バケットの `limit` は保存のみで強制しない
- 既定列 = done 列になる縁（例: To-Do と Doing を削除）では新規タスクは done=false のまま done 列に入る
- エラーコード値は独自（本家と一致する保証なし）
- argon2id 既定コストで登録1件 ~300ms。テスト時間の大半はこれ

## Key files & commands
- `server/src/app.ts`（createApp, ログ, エラー, info/health）、`db.ts`（MIGRATIONS）、`http.ts`（ErrorCode, 検証, ページング, 日付）、`auth.ts`
- `server/src/repo/*.ts`（SQL と loadOwned*）、`server/src/routes/*.ts`、`server/src/testkit.ts`（テスト用 setup/login）
- `bun test server` / `bunx biome check server` / `bunx tsc --noEmit -p tsconfig.json` / `make check`
- 起動: `PORT=3456 TASK_MANAGER_DB=./task-manager.db TASK_MANAGER_JWT_SECRET=... bun server/src/main.ts`
