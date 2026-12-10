# Tasks: 001-core-mvp
Execution mode: 2 並列ストリーム（server / web）。各ストリーム内は依存順に1セッションで一括実装。ファイル所有権は `server/**` と `web/**` で分離。

## T1: 基盤（app・DB・マイグレーション・ログ・info/health）
- [x] Status
- Done when: `bun test server/src/app.test.ts` が /info・/health・JSON ログ・マイグレーション再適用（AC24, AC25）を検証してグリーン
- Depends on: none
- Files: `server/src/{main,app,db,http}.ts`, `server/src/app.test.ts`
- Verify: `bun test server/src/app.test.ts`

## T2: 認証（register / login / user）
- [x] Status
- Done when: `bun test server/src/auth.test.ts` が AC1〜AC4 を検証してグリーン
- Depends on: T1
- Files: `server/src/auth.ts`, `server/src/repo/users.ts`, `server/src/routes/auth.ts`, `server/src/auth.test.ts`
- Verify: `bun test server/src/auth.test.ts`

## T3: プロジェクトと view
- [x] Status
- Done when: `bun test server/src/projects.test.ts` が AC5〜AC7 とプロジェクトの AC8 を検証してグリーン
- Depends on: T2
- Files: `server/src/repo/projects.ts`, `server/src/routes/projects.ts`, `server/src/projects.test.ts`
- Verify: `bun test server/src/projects.test.ts`

## T4: タスク CRUD と一覧
- [x] Status
- Done when: `bun test server/src/tasks.test.ts` が AC9〜AC13・AC23 とタスクの AC8 を検証してグリーン
- Depends on: T3
- Files: `server/src/repo/tasks.ts`, `server/src/routes/tasks.ts`, `server/src/tasks.test.ts`
- Verify: `bun test server/src/tasks.test.ts`

## T5: カンバンのバケットと done 連動
- [x] Status
- Done when: `bun test server/src/buckets.test.ts` が AC14・AC15 とバケットの AC8 を検証してグリーン
- Depends on: T4
- Files: `server/src/repo/buckets.ts`, `server/src/routes/buckets.ts`, `server/src/buckets.test.ts`
- Verify: `bun test server/src/buckets.test.ts`

## T6: ラベルとタスクラベル
- [x] Status
- Done when: `bun test server/src/labels.test.ts` が AC16・AC17 とラベルの AC8 を検証してグリーン
- Depends on: T4
- Files: `server/src/repo/labels.ts`, `server/src/routes/labels.ts`, `server/src/labels.test.ts`
- Verify: `bun test server/src/labels.test.ts`

## T7: web 基盤（API クライアント・ログイン/登録・レイアウト）
- [x] Status
- Done when: `bun test web/src/api.test.ts`（token 付与・エラー整形）がグリーンで、`make build` が通る
- Depends on: T1（契約は spec）
- Files: `web/src/{main.tsx,api.ts,api.test.ts,router.ts,styles.css}`, `web/src/pages/Login.tsx`, `web/src/components/Layout.tsx`
- Verify: `bun test web/src/api.test.ts && make build`

## T8: リスト表示（プロジェクト一覧・作成・タスク追加・完了）
- [x] Status
- Done when: `make build` が通り、T11 のデモ録画でプロジェクト作成とタスク追加・完了が映る（AC19）
- Depends on: T7
- Files: `web/src/pages/{Projects,ProjectList}.tsx`, `web/src/components/{TaskRow,Sidebar}.tsx`
- Verify: `make build`

## T9: タスク詳細編集とラベル
- [x] Status
- Done when: `make build` が通り、T11 のデモ録画で説明・期限・優先度・ラベルの保存後に一覧へ反映が映る（AC20, AC22）
- Depends on: T8
- Files: `web/src/components/{TaskDetail,LabelPicker}.tsx`, `web/src/pages/Labels.tsx`
- Verify: `make build`

## T10: カンバン表示
- [x] Status
- Done when: `make build` が通り、T11 のデモ録画で列変更が再読み込み後も保たれる（AC21）
- Depends on: T8
- Files: `web/src/pages/ProjectKanban.tsx`, `web/src/components/KanbanColumn.tsx`
- Verify: `make build`

## T11: 結合とデモ録画（UI 受け入れ確認）
- [x] Status
- Done when: `run scenarios/app-demo.json` が ok:true で、inspectSheet の全コマで AC18〜AC21 の操作結果が目視確認できる
- Depends on: T6, T9, T10
- Files: `scenarios/app-demo.json`
- Verify: `bun ~/.agents/skills/headless-demo-recorder/scripts/cli.ts run scenarios/app-demo.json`

## Parallel streams
- Stream server: T1 → T2 → T3 → T4 → T5 → T6
- Stream web: T7 → T8 → T9 → T10（T1 のコミット後に開始）
- 統合: T11（両ストリーム完了後、メインセッション）

## Learn 注記
- T8〜T10 の Done when（build + 正常系の録画）は緩すぎた。レビューで blocker 2件（全ページ取得・日時の往復）が見つかり修正済み（4a24f92）。次回の UI タスクは「51件以上」「TZ 2種」「API 失敗時」を Done when に含める
