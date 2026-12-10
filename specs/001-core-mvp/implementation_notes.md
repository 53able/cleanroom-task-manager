[web T7] ビュー取得は `GET /projects/{id}/views`（view_kind で list/kanban を選ぶ）を使う。登録成功後はログイン画面へ遷移（AC18 の「登録→ログイン」の文字通りの解釈）。
[web T8] タスク完了の切替は POST /tasks/{id} に title/description/due_date/priority/done を明示して送る（部分更新で他項目が消える実装でも壊れないため）。プロジェクト作成後はそのリスト表示へ遷移する。
[server T1] createApp(db, {jwtSecret, log}) takes an injectable log sink so the AC24 test can assert JSON lines without mocking; main.ts passes console.log. schema_version stores the count of applied migrations; migrate() is a no-op when the DB is newer than the binary (AC25 rollback).
[server T1] Error codes are our own table in server/src/http.ts (ErrorCode); unknown routes return {code:404,message}. Pagination total-pages = ceil(total/per_page), so 0 when empty.
