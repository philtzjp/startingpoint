## 開発ルール

作業を始める前に、https://raw.githubusercontent.com/philtzjp/startingpoint/main/START.md を curl で取得して全文を読み、書かれている手順に従ってください。

`vp` コマンドがなければ、[Vite+](https://viteplus.dev/) を入れてください。

スキルは `vp install` のたびに入り直します。入れるスキルは `package.json` の `skills` に書きます。`vp install` をせずに入れ直すときは、リポジトリの直下で次を実行します。

```sh
vp run skills
```

## コメント

コードそのものを、唯一の正本の仕様とします。メモや説明のコメントを書きません。`vite.config.ts` の `no-comments/disallowComments` が、lint の抑制や fallow の除外などの指示コメントを除いて止めます。仕様を別の Markdown ドキュメントに複製して増やしません。

Issue、PR、各コメントには、変更履歴として残す価値のある情報だけを書きます。重複として閉じるときにコメントは要らず、状況の実況や差分の言い換えも書きません。エージェントのモデル名の署名は、誰がどのエージェントでやったかが Git から読み取れないため、必ず付けます。書式は github スキルに従います。

## デプロイ

ロールバック不可能な作業のみ確認を行う。ビルドステップがデプロイを含む場合などに注意し、意図せぬ変更によるダウンタイムを発生させないように心がけつつ、コンテキスト的に、自律的な作業を求められている・包括的な許可を与えられていると判断できる場合は作業を継続する。

エージェントがすでに実行できる操作（`pulumi up` や、Actions の `workflow_dispatch` によるデプロイなど）の許可を求めても、何も増えません。守りは確認ではなく、次の技術的な規則に置きます。本番に出す変更は PR にします。デプロイはマージで自動では走らず、GitHub Actions の deploy ワークフローを `workflow_dispatch` で手動実行します。

- package.json に `deploy`、`clean`、`setup`、`rebuild`、`tasks` の名前のスクリプトを作りません。pnpm 11.0 以降は、これらの名前のスクリプトがあると組み込みコマンドの代わりに実行します。`pnpm --filter X deploy` が本番デプロイになることがあります。
- 組み込みの `deploy` を使うときは `pnpm pm deploy` と書きます。
- アプリの本番用スクリプトの名前は `deploy:production` にします。`startingpoint-require-ci` で守り、GITHUB_ACTIONS が true でなければ終了させます。ルートの package.json に本番用スクリプトを置きません。
- デプロイとリリースのワークフローは `workflow_dispatch` だけで起動します。push、tag、schedule、ラベルなど、自動のトリガーを付けません。
- リモートの DB のマイグレーションは CI でだけ実行します。
- wrangler の設定に `account_id` を書きません。CI が `CLOUDFLARE_ACCOUNT_ID` を渡します。

## リリース

`@startingpoint/config` と `@startingpoint/runtime` の版を上げる PR をマージしてから、Actions の release ワークフローを `workflow_dispatch` で実行し、`version` に `v<版>` を渡します。ワークフローが tag と GitHub Release を作り、.tgz を添付します。各リポジトリへの配信は philtzjp/automation の `align` で行います。`align` は `@startingpoint/config` の版と、spec の Actions と共有の依存の版をまとめて揃えます。
