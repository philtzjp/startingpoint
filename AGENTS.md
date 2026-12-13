## 開発ルール

作業を始める前に、https://raw.githubusercontent.com/philtzjp/startingpoint/main/START.md を curl で取得して全文を読み、書かれている手順に従ってください。

`vp` コマンドがなければ、[Vite+](https://viteplus.dev/) を入れてください。

スキルは `vp install` のたびに入り直します。入れるスキルは `package.json` の `skills` に書きます。`vp install` をせずに入れ直すときは、リポジトリの直下で次を実行します。

```sh
vp run skills
```

## コメント

コードにコメントを書きません。`vite.config.ts` の `no-comments/disallowComments` が、lint の抑制や fallow の除外などの指示コメントを除いて止めます。

## デプロイ

エージェントは手元からデプロイしません。本番へのデプロイ、本番 DB のマイグレーション、Cloudflare の認証情報を使う操作を、手元から実行しないでください。本番に出す変更は PR にします。デプロイはマージで自動では走らず、GitHub Actions の deploy ワークフローを `workflow_dispatch` で手動実行する別の手順です。エージェントが実行してよいのは、その手順を単独で行うときだけです。

- package.json に `deploy`、`clean`、`setup`、`rebuild`、`tasks` の名前のスクリプトを作りません。pnpm 11.0 以降は、これらの名前のスクリプトがあると組み込みコマンドの代わりに実行します。`pnpm --filter X deploy` が本番デプロイになることがあります。
- 組み込みの `deploy` を使うときは `pnpm pm deploy` と書きます。
- アプリの本番用スクリプトの名前は `ship` にします。`startingpoint-require-ci` で守り、GITHUB_ACTIONS が true でなければ終了させます。ルートの package.json に本番用スクリプトを置きません。
- デプロイのワークフローは `workflow_dispatch` だけで起動します。main への push や schedule など、自動のトリガーを付けません。
- リモートの DB のマイグレーションは CI でだけ実行します。
- wrangler の設定に `account_id` を書きません。CI が `CLOUDFLARE_ACCOUNT_ID` を渡します。
