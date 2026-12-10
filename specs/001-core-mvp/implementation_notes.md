[web T7] ビュー取得は `GET /projects/{id}/views`（view_kind で list/kanban を選ぶ）を使う。登録成功後はログイン画面へ遷移（AC18 の「登録→ログイン」の文字通りの解釈）。
[web T8] タスク完了の切替は POST /tasks/{id} に title/description/due_date/priority/done を明示して送る（部分更新で他項目が消える実装でも壊れないため）。プロジェクト作成後はそのリスト表示へ遷移する。
