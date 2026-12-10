# HANDOFF-web

## Goal
spec.md の UI 側 AC18〜AC22 を満たす React SPA（web/）を、API 契約（spec.md）だけを根拠に実装する。

## Decisions
- 依存追加なし。hash ルーター（router.ts）、状態は各ページの useState、fetch は api.ts のみ。
- ビューは `GET /projects/{id}/views` から view_kind で選ぶ。list は配列、kanban はバケット配列（tasks 入り）。
- 期限は date input、送信は `YYYY-MM-DDT00:00:00Z`、空は `0001-01-01T00:00:00Z`。
- 詳細の保存は タスク更新 → 列が変わっていれば bucket 移動 API。ラベル付与/解除は即時 API。
- 登録成功後は #/login へ（自動ログインしない）。

## Done
T7〜T10 実装・コミット済み。`bun test web`（4 pass）、biome（warning 3: CSS 詳細度のみ）、tsc、vite build がグリーン。

## Next
- server 完成後に実 API で通し確認（T11 デモ録画）。特に: GET /projects/{id}/views の形、POST /tasks/{id} が余分なキー(なし)で通るか、bucket 移動の応答。
- 問題があれば api.ts / 各ページの呼び出しのみ修正すればよい。

## Open questions & risks
- 実 API 未接続のため、契約の解釈違い（フィールド名・応答形）は未検証。
- カンバンのタスク追加 UI は未実装（spec 外。タスクはリスト表示で追加）。
- HTML5 DnD はヘッドレス録画で発火しない可能性あり。その場合は詳細の #task-bucket を使う。

## Key files & commands
- web/src/{api.ts,router.ts,main.tsx,styles.css}, pages/*, components/*
- `bun test web` / `bunx biome check web` / `bunx tsc --noEmit -p tsconfig.json` / `bunx vite build --config web/vite.config.ts`
