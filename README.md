<img src="assets/icon.svg" width="64" height="64" alt="">

# cleanroom-task-manager

セルフホスト型のタスク管理アプリです。[Vikunja](https://vikunja.io/) の公開 REST API の一部と互換になるよう、公開ドキュメントと画面で観察できる挙動だけを根拠に、ゼロから書きました（クリーンルーム実装）。

> [!NOTE]
> このプロジェクトは Vikunja の公式プロジェクトではなく、Vikunja の開発者とも関係ありません。Vikunja のソースコード、テスト、マイグレーション、翻訳ファイルは読んでおらず、コードも含んでいません。「Vikunja」の名前は、互換の対象を示すためだけに使っています。

## できること

- ユーザー登録とログイン（JWT、パスワードは argon2id でハッシュ化）
- プロジェクトの作成・編集・削除
- タスクの期限・優先度・説明・完了と、ラベルの付け外し
- リスト表示とカンバン表示（完了にすると Done 列へ移る）

API は `/api/v1` 配下です。作成は `PUT`、更新は `POST` を使います。日時は RFC3339 で、未設定は `"0001-01-01T00:00:00Z"` です。どちらも互換の対象に合わせています。範囲と受け入れ条件は [specs/001-core-mvp/spec.md](specs/001-core-mvp/spec.md) にあります。

共有・チーム・添付ファイル・コメント・リマインダーなどは実装していません。

## 動かし方

[Bun](https://bun.sh/) 1.4 以降が必要です。

```sh
bun install
bun run build
TASK_MANAGER_JWT_SECRET=$(openssl rand -hex 32) bun run start
```

`http://localhost:3456` で開きます。

| 環境変数 | 既定値 | 説明 |
| --- | --- | --- |
| `TASK_MANAGER_DB` | `./task-manager.db` | SQLite ファイルのパス |
| `TASK_MANAGER_JWT_SECRET` | 起動ごとにランダム生成 | JWT の署名鍵。未設定だと再起動でログインが切れる |
| `PORT` | `3456` | 待ち受けポート |

開発時は `bun run dev:server` と `bun run dev:web` を並べて起動します（5173 から 3456 へプロキシ）。

## 検証

```sh
make check   # lint・型検査・テスト・web ビルド
```

テストは実際の Hono アプリとインメモリ SQLite で通しています。

## 構成

| パス | 内容 |
| --- | --- |
| `server/src/` | API（Bun + Hono + bun:sqlite） |
| `web/src/` | SPA（React + Vite） |
| `specs/001-core-mvp/` | 仕様、計画、タスク、レビューの記録 |
| `docs/cleanroom.md` | 参照してよい情報源の一覧 |
| `demo/` | 制作過程を録画した進捗ボードと動画編集スクリプト |

## 作り方

AI エージェントが、[agentic-delivery-skills](https://github.com/53able/agentic-delivery-skills) の手順に沿って作りました。仕様、計画、並列実装、独立したレビュー、修正、再レビューの順に進めています。人が関わったのは、仕様の質問への回答と承認です。経緯は `specs/001-core-mvp/` に残しています。

## ライセンス

[MIT](LICENSE)
