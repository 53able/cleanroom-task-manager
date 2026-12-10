# 001-core-mvp
Ticket: なし（このセッションの依頼「Vikunja をクリーンルーム実装」）

## Goal
1人のユーザーが登録・ログインし、プロジェクトを作り、タスクを期限・優先度・ラベル付きで管理し、リストとカンバンの2つの表示で進められる。API は本家 Vikunja の公開 REST API（/api/v1）の該当部分とパス・メソッド・JSON キーが一致し、本家の公開ドキュメントだけを根拠に作られている。

## Constraints
- 根拠は docs/cleanroom.md の許可リストのみ（主: try.vikunja.io/api/v1/docs.json, 取得 2026-12-10, version v2.8.0-524）。本家ソースは読まない
- スタック: Bun 1.4 + Hono 5 + bun:sqlite（WAL）/ React 19 + Vite 8。1プロセスが `/api/v1/*` と SPA 静的ファイルを配信（ポート 3456）
- 認証: `Authorization: Bearer <JWT>`。HS256、有効期限 72時間。パスワードは argon2id
- 登録の検証: username 3〜250 文字・英数字と `_` `-` `.` のみ、email は `@` を含む 250 文字以内、password 8〜72 文字
- 作成は PUT、更新は POST（ラベル更新のみ PUT `/labels/{id}`）、削除は DELETE。成功時の削除応答は `{"message":"Successfully deleted."}`
- エラー応答は `{"code": <int>, "message": <string>}`。コード値は公開ドキュメントに一覧が無いため独自に定義する（推定）
- 日時は RFC3339（UTC）。未設定は `"0001-01-01T00:00:00Z"`（推定: 公開 API に形式の記載なし）
- 一覧系は `page`（既定1）・`per_page`（既定50、上限250）・`s`（タイトル部分一致）を受け、ヘッダ `x-pagination-total-pages` と `x-pagination-result-count` を返す
- 存在しない ID は 404、他ユーザーの所有物は 403
- プロジェクト作成時に view を4つ自動作成する: List(list), Gantt(gantt), Table(table), Kanban(kanban)。Kanban には列 "To-Do" "Doing" "Done" を作り、`default_bucket_id`=To-Do、`done_bucket_id`=Done（推定: 公開ドキュメントに既定値の記載なし）
- タスクの `index` はプロジェクト内で 1 からの連番、`identifier` は `#<index>`
- priority は 0〜5 の整数（0=未設定, 5=DO NOW）。範囲外は 400
- （learn 追記）UI の一覧は API の全ページを読む。期限はローカル日付として扱い（ローカル 0 時を UTC で保存）、変更していない日時フィールドは送り返さない
- （learn 追記）リクエスト本文は 2 MB まで（超過は 413）、ログインのパスワードは 72 文字まで。列削除で既定列が done 列だけになった場合は `done_bucket_id=0` にする
- UI は日本語。カンバンの列移動はドラッグ操作に加え、タスク詳細の「列」選択でも行える（キーボード・自動操作で再現できるように）

## API（MVP で実装する公開エンドポイント）
- `GET /info` / `POST /register` / `POST /login` / `GET /user`
- `GET|PUT /projects`, `GET|POST|DELETE /projects/{id}`, `GET /projects/{id}/views`
- `PUT /projects/{id}/tasks`, `GET /tasks`, `GET|POST|DELETE /tasks/{id}`, `GET /projects/{id}/views/{view}/tasks`
- `GET|PUT /projects/{id}/views/{view}/buckets`, `POST|DELETE /projects/{id}/views/{view}/buckets/{bucket}`, `POST /projects/{id}/views/{view}/buckets/{bucket}/tasks`
- `GET|PUT /labels`, `GET|PUT|DELETE /labels/{id}`, `GET|PUT /tasks/{id}/labels`, `DELETE /tasks/{id}/labels/{label}`, `POST /tasks/{id}/labels/bulk`

## Acceptance Criteria
認証
- [ ] AC1: When 有効な username/email/password で `POST /register` すると、the system shall 200 と `id, username, email, created, updated` を含むユーザーを返し、`password` を含めない
- [ ] AC2: If 同じ username で再登録すると、the system shall 400 を返す
- [ ] AC3: When 正しい資格情報で `POST /login` すると、the system shall 200 と `{token}` を返し、その token で `GET /user` が 200 になる
- [ ] AC4: If パスワード誤り、または token なしで保護ルートを呼ぶと、the system shall それぞれ 412、401 を返す
プロジェクト
- [ ] AC5: When `PUT /projects` に title を送ると、the system shall 201 とプロジェクトを返し、`views` に list/gantt/table/kanban の4件を含む
- [ ] AC6: When `GET /projects` を呼ぶと、the system shall 自分のプロジェクトだけを返し、`s` で絞り込み、ページングヘッダを付ける
- [ ] AC7: When `POST /projects/{id}` で title を変えると 200 で反映され、`DELETE` すると 200 の後 `GET` が 404 になり、そのタスクも取得できない
- [ ] AC8: If 他ユーザーのプロジェクト・タスク・ラベル・バケットを読む/変更する/消すと、the system shall 403 を返し、データを変えない
タスク
- [ ] AC9: When `PUT /projects/{id}/tasks` に title を送ると、the system shall 201 と `index`（連番）・`identifier`・`bucket_id`（= kanban の default bucket）を返す
- [ ] AC10: When `POST /tasks/{id}` で description・due_date・priority・done を更新すると、the system shall 200 で反映し、done=true なら `done_at` を設定、false なら未設定値に戻す
- [ ] AC11: If title が空、または priority が 0〜5 外なら、the system shall 400 を返す
- [ ] AC12: When `GET /tasks` に `sort_by=due_date&order_by=asc` や `s` を付けると、the system shall 自分の全プロジェクトのタスクをその条件で返す
- [ ] AC13: When list view の `GET /projects/{id}/views/{view}/tasks` を呼ぶと、the system shall タスク配列を返し、kanban view では各バケットに `tasks` を入れたバケット配列を返す
カンバン
- [ ] AC14: When `PUT .../buckets` で列を作ると 201、`POST .../buckets/{b}` で title 変更、`DELETE` で削除し、削除した列のタスクは default bucket へ移る。If 最後の1列を消そうとすると、the system shall 400 を返す
- [ ] AC15: When タスクを done bucket へ移すと、the system shall done=true にし、タスクを done にすると done bucket へ移す。done bucket から他の列へ移すと done=false にする
ラベル
- [ ] AC16: When ラベルを PUT で作成・PUT `/labels/{id}` で更新・DELETE で削除すると、the system shall それぞれ 201/200/200 を返し、`GET /labels` は自分のラベルだけを返す
- [ ] AC17: When `PUT /tasks/{id}/labels` で付与・`DELETE` で外す・`POST .../labels/bulk` で置き換えると、the system shall `GET /tasks/{id}` の `labels` に反映する。If 同じラベルを二重に付けると 400
UI
- [ ] AC18: When 未ログインで開くと、the system shall ログイン画面を表示し、登録→ログイン後にプロジェクト一覧へ遷移する。token は localStorage に保持し再読み込み後もログイン状態を保つ
- [ ] AC19: When プロジェクトを作りタスクを追加すると、the system shall リスト表示に即時表示し、チェックで完了にすると完了表示に変わる
- [ ] AC20: When タスクを開くと、the system shall 説明・期限・優先度・ラベル・列を編集でき、保存後に一覧へ反映する
- [ ] AC21: When カンバン表示に切り替えると、the system shall 列ごとにタスクを表示し、列の変更（ドラッグまたは詳細の選択）が再読み込み後も保たれる
本番品質
- [ ] AC22 (Failure-mode): If API が失敗すると、the system shall UI にエラーメッセージを出し、入力中のフォーム内容を消さない
- [ ] AC23 (Concurrency): While 同じプロジェクトへ 20 件のタスク作成を同時に行うと、the system shall index を重複なく 1〜20 で採番する
- [ ] AC24 (Observability): The system shall 各リクエストを1行 JSON（method, path, status, ms）で標準出力に記録し、`GET /api/v1/health` で 200 を返す
- [ ] AC25 (Rollback): When 起動時にスキーマ版が古い DB を開くと、the system shall 追加のみのマイグレーションを適用し既存データを保つ。旧バイナリで新 DB を開いても起動できる（列追加のみのため）

## Out of Scope
- 共有（チーム・リンク共有・他ユーザーへの権限付与）、添付・コメント・リマインダー・繰り返し・担当者・関連タスク・サブタスク
- Gantt / Table の UI（view レコードは作るが画面は作らない）、保存フィルタ、プロジェクト階層の UI、アーカイブ・ゴミ箱
- TOTP、OpenID Connect、LDAP、メール送信、CalDAV、Webhook、インポート、API トークン、refresh token
- 本家ソースコードの参照

## Success signal
`make check` がグリーンで、録画したデモ（登録→プロジェクト作成→タスク追加・編集・ラベル付与→カンバンで完了列へ移動）が途中で失敗せずに最後まで通る。

## Open Questions
- なし（スコープ・スタック・API 互換・動画形式は 2026-12-10 に依頼者が選択済み）

## Follow-on work
- プロジェクト共有と権限（max_permission）、Table / Gantt view、フィルタ構文（`filter=`）
- （review 由来）ログイン試行回数の制限、カンバンの列ごとのページングと N+1 解消、RFC3339 の厳格な日付検証、ユーザー名の大文字小文字の正規化、ログイン後に元の画面へ戻す、TaskDetail の due_date 未送信を守る UI テスト
