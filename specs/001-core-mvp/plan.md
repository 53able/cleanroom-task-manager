# Plan: 001-core-mvp
Spec: ./spec.md

## Approach
- server: Hono app を `createApp(db)` で生成する関数にし、テストはインメモリ SQLite で同じ app を叩く（AGENTS.md の規約）。層は `routes/*`（HTTP 変換と入力検証）→ `repo/*`（SQL と所有者チェック）→ `db.ts`（接続・マイグレーション）。
- 所有者チェックは repo 層の `loadOwned*()` に集約し、全ルートが通る（IDOR を1箇所で防ぐ）。
- マイグレーションは `schema_version` テーブル + 追加のみの SQL 配列。起動時に未適用分を適用（AC25）。
- タスク index 採番は `BEGIN IMMEDIATE` トランザクション内で `MAX(index)+1`（AC23）。
- web: React 19 + 素の CSS。状態はページ単位の `useState` + `api.ts` の薄い fetch ラッパー。ルーティングは hash ベースの自前実装（依存追加を避ける）。
- 配信: server が `web/dist` を静的配信し、未知パスは index.html を返す。

## Trade-Offs
| 選択 | 採用理由 | 不採用案 | 切り替える条件 |
| --- | --- | --- | --- |
| bun:sqlite 直書き SQL | 依存ゼロ・テストが速い・スキーマが小さい | Drizzle 等の ORM | テーブルが15を超え、手書き SQL の重複がレビューで問題になったら |
| 自前 hash ルーター | ルートが5つ程度で依存追加（Ask first）を避けられる | react-router | 画面が10を超える、またはネストしたレイアウトが必要になったら |
| JWT のみ（refresh なし） | spec の Out of Scope。72h で十分 | refresh cookie | 長期セッションの要望が出たら |
| 所有者=唯一の権限 | 共有が Out of Scope | ACL テーブル | 共有機能を spec 化したら（Follow-on） |
| （learn 追記）web を API 無しで先行実装 | 並列化で時間短縮。契約不一致は 0 件だった | 結合後に web を書く | 件数・日時の往復など実データ依存の欠陥がレビューまで残ったため、次回は web の各タスクで実サーバーに対する確認を Done when に入れる |
| バックエンドと web を並列実装 | API 契約が spec で固定済み、ファイル所有権が server/ と web/ で分離できる | 直列実装 | 契約の解釈違いが統合で3件以上出たら直列に戻す |

## Files Affected
- `server/src/main.ts` — 起動・静的配信
- `server/src/app.ts` — createApp、エラーハンドラ、リクエストログ、/info、/health
- `server/src/db.ts` — 接続、マイグレーション
- `server/src/auth.ts` — JWT、パスワード、middleware
- `server/src/http.ts` — エラー型、ページング、日時変換
- `server/src/repo/{users,projects,tasks,buckets,labels}.ts`
- `server/src/routes/{auth,projects,tasks,buckets,labels}.ts`
- `server/src/*.test.ts` — AC 単位の統合テスト
- `web/src/{main.tsx,api.ts,router.ts,styles.css}`, `web/src/pages/*`, `web/src/components/*`
- `scenarios/app-demo.json` — 受け入れ確認を兼ねたデモ録画

## Feature flag
不要（理由: 新規アプリで旧経路が存在しない。戻し方はコミット単位の revert と、追加のみマイグレーションによる旧バイナリでの起動（AC25））

## Sequencing
1. T1 基盤（理由: 全ルートが app/db/エラー形式に依存）
2. T2 認証（理由: 以降のルートが認証 middleware と user_id に依存）
3. T3 プロジェクト+view（理由: タスク・バケットがプロジェクトと kanban view に依存）
4. T4 タスク → T5 バケット/done 連動 → T6 ラベル（T5 は T4 の bucket_id、T6 は T4 のタスク取得に依存）
5. web T7〜T10 は T1 完了後から並列（API 契約は spec 固定。結合確認は T6 完了後）
6. T11 デモ録画で UI の AC を確認（全タスクに依存）

## Stop conditions / Escalation（問い合わせ先: 依頼者（このチャット）、待機中は変更を進めない）
- 同等の2案で判断できない → 2案と推奨を示して質問し待機
- 同じ原因でテスト3連続失敗 / 修正試行が計5回 → 停止して報告（テストを緩めない）
- spec と矛盾する公開ドキュメントの記述を見つけた → 停止して報告
- 本家ソースを見ないと決められない点が出た → 推定で決め implementation_notes.md に記録（停止はしない。spec の「推定」と同じ扱い）
- 依存パッケージ追加が必要になった → 質問
