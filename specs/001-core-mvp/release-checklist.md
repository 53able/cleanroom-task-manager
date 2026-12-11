# Release checklist: 001-core-mvp（ローカル / セルフホスト向け初回リリース）

前提: 本番環境・既存利用者は存在しない。配布形態は単一プロセス（`bun server/src/main.ts`）+ SQLite ファイル。以下はこの前提での判定。

- [x] plan.md の Feature flag 判断どおり: 不要（理由を転記: 新規アプリで旧経路が存在しない。戻し方はコミット単位の revert と、追加のみマイグレーションによる旧バイナリでの起動）
- [x] flag 不要時のロールバック手順: 旧コミットのバイナリで同じ DB を起動できる（確認方法: `server/src/app.test.ts` の AC25 テスト「a real v1 DB with data upgrades to the latest schema」と、マイグレーションが列/テーブル追加のみであることのレビュー）
- [x] 展開方式: 単一インスタンスのため canary 不可。segment（開発者ローカル → デモ録画 → 依頼者の手元）で段階確認。判定指標: `make check` green、デモ録画が全手順 ok、`/api/v1/health` 200
- [ ] 自動ロールバック条件: なし（SLO・監視基盤が無い。未対応として明記）
- [x] migration は後方互換: 追加のみ。schema_version で管理、トランザクション内で適用
- [x] expand-and-contract の現在段階: 追加のみ（削除段階は無い）
- [x] backfill: 無し
- [x] 冪等性: タスク作成は非冪等（同じ要求の再送で2件できる）。UI 側で送信中の多重送信を抑止（review round 1 W1）。非同期処理・キューは無い
- [x] roll-forward 計画: データ破壊を伴う不具合は SQLite ファイルのバックアップ（起動前に `cp task-manager.db task-manager.db.bak`）から戻し、修正版を出す
- [x] 大規模移行: 該当なし
- [x] 新経路の logs: 1リクエスト1行 JSON（method, path, status, ms）、`/api/v1/health`。metrics / traces は無い（spec AC24 の範囲どおり）
- [x] rollback.md: 不要（戻しにくい変更が無い）
- [x] flag debt: flag 無し
- [ ] 初回ロールアウト後の監視担当: 依頼者（手元で起動する場合）。時間帯の取り決め無し
- [ ] 自動検知・自動ロールバックの発火検証: 未検証（仕組み自体が無い）

## 未充足項目と判断
自動ロールバック・監視担当・発火検証の3項目は未充足。公開サーバーへのデプロイ前に、少なくとも死活監視（`/api/v1/health`）と DB バックアップの自動化を用意すること。ローカル / 個人のセルフホスト利用に限ればリリースを止める理由にはならないと判断し、依頼者に明示して確認を取る。

## 運用手順（runbook 抜粋）
- 起動: `bun install && bun run build && TASK_MANAGER_JWT_SECRET=<32byte hex> bun run start`
- JWT secret 未設定だと再起動でログインが切れる（全トークン無効化）
- バックアップ: 停止中に `task-manager.db` をコピー（WAL 有効のため稼働中のコピーは `sqlite3 task-manager.db ".backup out.db"` を使う）
