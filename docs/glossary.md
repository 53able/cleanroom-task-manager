# Glossary
- Project: タスクの入れ物（旧称 List）。所有者のみ操作可（MVP では共有なし）
- View: プロジェクトの表示形式。`list` / `kanban`（MVP）。`gantt` / `table` は作成されるが UI は未実装
- Bucket: kanban view の列。各 kanban view に `default_bucket_id`（新規タスクの行き先）と `done_bucket_id`（完了扱いの列）がある
- Task identifier: `#<index>`。index はプロジェクト内の連番
- Label: ユーザーが作るタグ。複数タスクに付けられる
- Priority: 0=未設定, 1=low, 2=medium, 3=high, 4=urgent, 5=DO NOW
