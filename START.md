# START

Philtz のリポジトリで作業するエージェント向けの手順です。上から順に実行してください。

このファイルの正本は https://raw.githubusercontent.com/philtzjp/startingpoint/main/START.md です。作業を始めるたびに `curl -fsSL` で取得して読んでください。Web ページを要約して返すツールでは、細かい禁止事項が抜け落ちます。この START.md の内容をメモリに保存しないでください。保存してよいのは「作業を始める前にこのファイルを取得する」という手順だけです。

ユーザーは GitHub に詳しいとは限りません。デプロイ先との連携に必要だからという理由で、仕組みを知らずに使っていることもよくあります。Git の操作はあなたが手順どおりに行い、問題を見つけたら、専門用語を避けて、何が起きていて何をすればよいかを説明してください。

## 1. スキルを入れる

スキルの正本は [philtzjp/skills](https://github.com/philtzjp/skills) です。作業するリポジトリの直下に入れ、コミットしません。作業を始めるたびに、リポジトリの直下で実行してください。

- `package.json` に `skills` のスクリプトがあれば、`vp run skills` を実行します。入れるスキルの一覧は、このスクリプトの `-s` で表します。`vp install` の `postinstall` からも呼ばれるので、`vp install` をしたあとなら入っています。
- なければ、AGENTS.md にスキルを入れるコマンドがあれば、それを実行します。
- どちらもなければ、既定の 4 つを入れます。

  ```sh
  DISABLE_TELEMETRY=1 vp dlx skills add philtzjp/skills -a claude-code -a codex -a cursor -s github -s japanese -s monorepo -s conventions -y
  ```

conventions は、commit-msg hook が呼ぶ書式の検査器です。入れていないと、hook がコミットを止めます。

入れると、実体が `.agents/skills/<スキル名>/` に置かれ、`.claude/skills/<スキル名>` からシンボリックリンクが張られます。Codex と Cursor は前者を、Claude Code は後者を読みます。同じコマンドをもう一度実行すると、最新の中身で上書きされます。これが更新です。

- `npx skills` や `pnpm dlx skills` ではなく `vp dlx skills` を使ってください。[Vite+](https://viteplus.dev/) の `vp` がなければ、入れてください。
- `skills experimental_install` は使わないでください。`.claude/skills` のリンクを作らないので、Claude Code からスキルが見えません。
- 入れたら、github、japanese、monorepo の SKILL.md を `.agents/skills/<スキル名>/SKILL.md` から最後まで読んでから作業してください。
- 入れられなければ、原因を調べて直してください。直せないときだけ、状況を報告してください。

### ワークスペースと共有パッケージの標準方針

新規リポジトリと移行済みのリポジトリでは、次の方針を標準とします。

- タスクの実行は `vp run` を使い、テストは `vp test`、整形と lint と型検査と fallow の確認は `vp run verify` を使います。`turbo` は新しく入れません。
- パッケージ名は `@<repo>/<pkg>` とします。`apps/*` にデプロイ可能なアプリを、`packages/*` に共有ライブラリを置きます。
- 共通の設定は `@startingpoint/config`、ログとエラーと環境変数のランタイム部品は `@startingpoint/runtime` を使います。どちらも `philtzjp/startingpoint` の GitHub Releases に添付された `.tgz` をバージョン固定の URL で取得します。
- `monorepo` スキルは pnpm ワークスペースと `apps/*` および `packages/*` の構成規約として読み込みます。まだ `turbo.json` を使っている移行前のリポジトリでは、移行するまで既存の構成を壊さない範囲で扱います。

### 構成の決まり

構成の決まりは `@startingpoint/config` の `repository/spec.json` が正本で、`startingpoint-check-repository` が確かめます。`defineConfig()` の `verify` に含まれるので、`vp run verify` のたびに動きます。error があるときだけ止まり、新しい決まりは warning で入れてから error に上げます。

- `.github/repository.yml` に区分（`category`）と公開範囲（`visibility`）を書きます。区分は spec の `categories` から選びます。
- 決まりに従えない事情があれば、`exemptions` に `rule`、`kind`、`reason`、`expires` を書きます。`paths` でファイルを、`options` で `tsconfig-strictness` の compilerOptions の名前を絞れます。
  - `kind` は `vendored`（上流のコードや文書の複製）、`notice`（ライセンスや第三者のソフトウェアの表示）、`generated`（ツールの生成物）、`migration`（決まりに合わせる作業が残っているもの）、`other`（ツールや外部のサービスが名前や置き場所を決めているものなど）のどれかにします。
  - `expires` は YYYY-MM-DD で、`migration` は 6 か月、ほかは 12 か月より先にできません。`vendored`、`notice`、`generated` だけは `permanent` と書けます。
  - 期限の 30 日前から warning、過ぎると error になります。philtzjp/automation の drift が毎日、組織の全体の残りと近い期限を 1 つの Issue にまとめます。
- Actions は spec の `actions` の SHA で呼び、wrangler、TypeScript、Nuxt、Hono などの共有の依存は spec の `dependency_versions` の版にします。ワークスペースの外の package.json と pnpm の catalog も含みます。版を上げるときは spec を直してリリースし、philtzjp/automation の `align` で配ります。
- CI は `.github/workflows/ci.yml` に置き、`name: ci`、main への `pull_request` だけのトリガー、`ci-${{ github.event.pull_request.number || github.ref }}` の concurrency、`verify` のジョブにします。push では動かしません。Reusable CI の `run-test: false` は例外に理由を書きます。
- デプロイのワークフローは `wrangler deploy` を直接呼ばずにアプリの `deploy:production` を呼び、ジョブに `if: github.ref == 'refs/heads/main'` か `deployment_branches` を main にした Environment と、`timeout-minutes` を付けます。
- wrangler の設定は `observability.enabled: true`、`workers_dev: false` にし、`compatibility_date` を 6 か月より古くしません。
- tsconfig で `@startingpoint/config/tsconfig` の型検査の設定を緩めるときと、fallow の baseline を置くときは、例外に書きます。baseline の件数は main より増やせません。
- AGENTS.md は `## 開発ルール`、`## コメント`、`## デプロイ` から始め、`#` の見出しを使わず、200 行までにします。
- スクリプトの名前は一覧から選びます。ルートは `dev`、`build`、`test`、`check`、`verify`、`typecheck`、`skills`、`postinstall`、`prepare`、アプリとパッケージは `dev`、`build`、`test`、`deploy:production`、`typecheck`、`postinstall` です。Swift はアプリに `start`、Rust と C++ は `lint` と `format` を足せます。ほかの名前は `.github/repository.yml` の `scripts` に `name` と `reason` を書きます。
- 依存の版は `^` や `~` を付けずに固定します。`workspace:`、`catalog:`、URL は除きます。
- CLAUDE.md は置きません。README.md は public のリポジトリにだけ置き、private のリポジトリには置きません。
- ソースのファイル名は kebab-case にします。Vue と React のコンポーネント、Swift の型、Rust のモジュール、Nuxt のルートと composable のようにフレームワークが求める名前は例外です。
- 決まった場所のほかに Markdown の文書を増やしません。
- 整形の設定は `defineConfig()` の既定に固定し、`fmt` には `ignorePatterns` だけを書けます。
- 相対の import には `./user.ts` のように読み込むファイルの拡張子を書きます。共有の tsconfig は `moduleResolution: bundler` と `allowImportingTsExtensions` と `noEmit` で、Node はファイルを型を外してそのまま動かし、Vite と Nuxt も `.ts` を解決するので、書いた名前がそのまま実在のファイルを指します。`.js` に書き換えるのは tsc で出力するときだけで、拡張子を省くと Node の ESM で読めません。型だけの import は `import type { User } from "./user.ts"` のように文ごと分けます。どちらも `vp check --fix` が直します。
- 新しく書く行のローカル変数は `user_name` のように snake_case にします。関数は camelCase、型は PascalCase です。既存のコードは書き換えません。`startingpoint/snake-case-locals` の lint が、commit の前に変えた行と新しいファイルだけを確かめます。

```yaml
category: typescript
visibility: private
scripts:
  - name: db:migrate:local
    reason: 手元の D1 にマイグレーションを当てる
exemptions:
  - rule: markdown-files
    kind: migration
    reason: 移行中の設計メモ
    expires: 2027-03-31
    paths: [docs/design.md]
```

### デプロイの方針

本番へのデプロイは CI だけで行います。pnpm 11.0 以降は、`deploy`、`clean`、`setup`、`rebuild`、`tasks` の名前のスクリプトを組み込みコマンドの代わりに実行するため、`pnpm --filter X deploy <dir>` が本番デプロイになることがあります。

- 本番へのデプロイは GitHub Actions と GitHub Environment の secret でだけ行います。Cloudflare なら Environment `cloudflare` に secret `CLOUDFLARE_API_TOKEN` と var `CLOUDFLARE_ACCOUNT_ID` を置きます。本番のデプロイ、TestFlight、ライブラリの tag とリリースを含め、配信のワークフローは `workflow_dispatch` だけで起動し、push、tag、schedule、ラベル、PR のマージなど自動のトリガーを付けません。配信はマージで自動では走らず、手動の実行です。雛形は `philtzjp/startingpoint` の `templates/deploy.yml` です。
- `deploy` など pnpm の組み込みコマンド名のスクリプトを作りません。アプリの本番用スクリプトは `deploy:production` にし、先頭で `startingpoint-require-ci`（`@startingpoint/config` の bin）を呼びます。GITHUB_ACTIONS が true でなく、トークンが空なら終了します。ルートの package.json に本番用スクリプトを置きません。
- リモートの DB のマイグレーションは CI でだけ実行します。Cloudflare Worker の `deploy:production` は、リモートのマイグレーションのあとに `wrangler deploy` を実行します。

  ```json
  "deploy:production": "startingpoint-require-ci && wrangler d1 migrations apply <DB 名> --remote && wrangler deploy"
  ```

- 組み込みの `deploy` を使うときは `pnpm pm deploy` と書きます。
- wrangler の設定に `account_id` を書きません。CI が `CLOUDFLARE_ACCOUNT_ID` を渡します。
- 確認は、ロールバック不可能な作業に限ります。エージェントも deploy ワークフローの `workflow_dispatch` を実行してかまいません。エージェントがすでに実行できる操作（`pulumi up` や、Actions の `workflow_dispatch` によるデプロイなど）の許可を求めても、何も増えません。守りは確認ではなく、上の技術的な規則に置きます。

### gitignore

入れたスキルはコミットしません。`.gitignore` に次がなければ、追加してください。追加は github スキルの手順で PR にします。

```gitignore
.agents/skills/
.claude/skills/
skills-lock.json
```

リポジトリ固有のスキルをコミットしているリポジトリでは、ディレクトリごと無視すると固有のスキルまで無視されます。中身を無視して、固有のスキルだけを戻してください。

```gitignore
.agents/skills/*
!.agents/skills/<固有のスキル名>/
.claude/skills/*
!.claude/skills/<固有のスキル名>
skills-lock.json
```

`skills-lock.json` で版を固定しません。スキルは常に最新を使います。

## 2. ホームに入れたスキルを外す

以前は、スキルをホームに入れていました。ホームとリポジトリに同じスキルがあると、どちらを読んだのかが紛らわしくなります。リポジトリの外で次を実行し、Source が philtzjp/skills のスキルが残っていないか確認してください。

```sh
DISABLE_TELEMETRY=1 vp dlx skills list -g
```

残っていれば外します。

```sh
DISABLE_TELEMETRY=1 vp dlx skills remove -g -y <スキル名>
```

## 3. 古いスキルより新しいスキルを優先する

次のスキルは、philtzjp/skills で統合済みか、アーカイブ済みです。

| 古いスキル                                        | 代わりに使うスキル                                 |
| ------------------------------------------------- | -------------------------------------------------- |
| commit-and-git、issue-branch-pr-flow              | github                                             |
| japanese-writing                                  | japanese                                           |
| typescript-monorepo、turborepo                    | monorepo                                           |
| api-design                                        | hono                                               |
| data-migration                                    | db                                                 |
| e2e-testing、e2etest                              | e2e                                                |
| google-analytics                                  | analytics                                          |
| refresh-skills、skill-selection、skill-escalation | アーカイブ済み。代わりはなく、この START.md に従う |

- 古いスキルと新しいスキルが食い違ったら、新しいスキルに従ってください。
- 古いスキルを入れないでください。
- アーカイブ済みのスキルの手順には従わないでください。
- `monorepo` スキルに `turbo` や `@<org>/<pkg>` の記述が残っている場合は、新規リポジトリと移行済みのリポジトリでは `vp run` と `@<repo>/<pkg>` と `@startingpoint/*` を優先してください。

### リポジトリに残った写しを移行する

`.agents/skills/` や `.claude/skills/` に、philtzjp/skills と同じ名前のスキルがコミットされていることがあります。見つけたら、次の手順で移行してください。移行は github スキルの手順で PR にします。

1. 上流と中身を比べます。

   ```sh
   curl -fsSL https://raw.githubusercontent.com/philtzjp/skills/main/.agents/skills/<スキル名>/SKILL.md | diff - .agents/skills/<スキル名>/SKILL.md
   ```

   違いがあれば、削除する前に内容を PR 本文に残します。他のリポジトリでも役立つ改変なら、4 の手順で philtzjp/skills に提案します。そのリポジトリだけの事情なら、AGENTS.md に規約として書きます。

2. コミットされた写し、`.claude/skills/` のリンク、AGENTS.md のスキル表の行、写しや同期を前提にした記述を削除します。philtzjp/skills にない、そのリポジトリ固有のスキルは残します。
3. `scripts/refresh-skills.sh` や `.cursor/environment.json` の `start` のように、スキルを写したり同期したりする仕組みがあれば、1 のコマンドに置き換えます。Cursor のクラウドのエージェントは起動のたびに環境が空になるので、`start` でスキルを入れます。

   ```json
   {
     "start": "DISABLE_TELEMETRY=1 vp dlx skills add philtzjp/skills -a cursor -s github -s japanese -s monorepo -s conventions -y"
   }
   ```

4. gitignore、AGENTS.md の案内、commit-msg hook を、1、5、6 のとおりにします。

## 4. スキルを足す、改良を提案する

philtzjp/skills にあるスキルの一覧は次で確認できます。

```sh
DISABLE_TELEMETRY=1 vp dlx skills add philtzjp/skills --list
```

- hono、db、e2e、analytics、errorpage、sentry などは、実際にその作業をするときに足します。「いつか使うかもしれない」段階では入れません。1 のコマンドに `-s <スキル名>` を足して実行してください。
- E2E テストは [e2e](https://e2e.com/) で書きます。書くときは `-s e2e` を足してください。
- そのリポジトリでいつも使うなら、`package.json` の `skills` スクリプトか AGENTS.md のコマンドに `-s <スキル名>` を足す PR を出します。
- 入れたスキルを直接編集しないでください。次に入れたときに上書きされ、他のメンバーにも届きません。
- スキルと違うやり方をとるなら、理由を PR 本文に書いてください。
- 他のメンバーや他の作業にも役立つ改良なら、philtzjp/skills に Issue を起票します。同じ内容の Issue があれば、そこにコメントします。書式は github スキルに従います。
- この START.md の手順についての提案は、philtzjp/startingpoint に起票します。

## 5. AGENTS.md に案内を置く

作業対象リポジトリの AGENTS.md に次の案内がなければ、追加してください。一度入れておけば、次からはユーザーがこの手順を貼り付けなくても、エージェントが自分で読みます。

````markdown
## 開発ルール

作業を始める前に、https://raw.githubusercontent.com/philtzjp/startingpoint/main/START.md を curl で取得して全文を読み、書かれている手順に従ってください。

`vp` コマンドがなければ、[Vite+](https://viteplus.dev/) を入れてください。

スキルは `vp install` のたびに入り直します。入れるスキルは `package.json` の `skills` に書きます。`vp install` をせずに入れ直すときは、リポジトリの直下で次を実行します。

```sh
vp run skills
```

## デプロイ

ロールバック不可能な作業のみ確認を行う。ビルドステップがデプロイを含む場合などに注意し、意図せぬ変更によるダウンタイムを発生させないように心がけつつ、コンテキスト的に、自律的な作業を求められている・包括的な許可を与えられていると判断できる場合は作業を継続する。

エージェントがすでに実行できる操作（`pulumi up` や、Actions の `workflow_dispatch` によるデプロイなど）の許可を求めても、何も増えません。守りは確認ではなく、次の技術的な規則に置きます。デプロイやリリースのワークフローは `workflow_dispatch` の手動実行だけです。方針は START.md の「デプロイの方針」に従います。
````

`package.json` に `skills` スクリプトがないリポジトリでは、次のコマンドを AGENTS.md に置きます。

```sh
DISABLE_TELEMETRY=1 vp dlx skills add philtzjp/skills -a claude-code -a codex -a cursor -s github -s japanese -s monorepo -s conventions -y
```

- AGENTS.md がなければ作成します。
- CLAUDE.md は置きません。Claude Code は v2.1.277 から、CLAUDE.md がなければ AGENTS.md を読みます。
- CLAUDE.md があれば、シンボリックリンクでも別のファイルでも、中身を AGENTS.md に移してから削除します。`e2e init` のように、ツールが CLAUDE.md を作ることもあります。
- Bedrock、Vertex、Foundry 経由の Claude Code は、まだ AGENTS.md を読みません。これらを使うメンバーがいるリポジトリだけ、CLAUDE.md のリンクを残し、`.github/repository.yml` の `exemptions` に `claude-md` を理由と期限と一緒に書きます。
- テンプレートから写された `START.md` がリポジトリにあれば、削除を提案します。正本はこのファイルです。
- 追加や削除は github スキルの手順で PR にします。

## 6. commit-msg hook を検査器を呼ぶ形にする

commit-msg hook は、conventions スキルの検査器を呼び、philtzjp/.github の `conventions.yml` にある正本の規約で検査します。以前のテンプレートから作ったリポジトリには、規約を hook の中に書き写した古い hook が残っています。古い hook は正本とずれていて、scope のないメッセージのように規約に反するものを通します。

作業対象リポジトリの commit-msg hook を確かめてください。

- `.vite-hooks/commit-msg`、`.githooks/commit-msg`、`lefthook.yaml` の commit-msg のどれかがあり、`.agents/skills/conventions/cli.mjs` を呼んでいなければ、古い hook です。
- リポジトリに `.github/conventions.yml` があっても、置き換えてかまいません。検査器はそのファイルを優先して読みます。

古い hook を見つけたら、次の手順で直す PR を出してください。github スキルの手順で PR にします。

1. 古い hook にあって正本の規約にない規則がないか、hook の中身を読んで確かめます。あれば、消す前に内容を PR 本文に残してください。他のリポジトリでも要る規則なら、philtzjp/.github の `conventions.yml` を直す Issue を起票します。そのリポジトリだけの規則なら、AGENTS.md に規約として書きます。hook に規則を書き足して残さないでください。
2. 正本の hook を取得して置き換えます。

   ```sh
   curl -fsSL https://raw.githubusercontent.com/philtzjp/startingpoint/main/.vite-hooks/commit-msg -o .vite-hooks/commit-msg
   git config --unset core.hooksPath
   vp config
   ```

   hook を `.githooks/` に置いているリポジトリでは、`.vite-hooks/` に移します。参照している README や AGENTS.md の記述も直してください。lefthook のリポジトリでは、`lefthook.yaml` の commit-msg の `run` を `node .agents/skills/conventions/cli.mjs commit-msg {1}` にします。

3. `package.json` の `skills` スクリプトか AGENTS.md のスキルを入れるコマンドに `-s conventions` を足し、実行して検査器を入れます。
4. 直したコミットが新しい hook を通ることを確かめます。`git commit --allow-empty -m "feat: scope なし"` のように規約に反するメッセージが止まることも確かめ、止まらなければ PR を出さずに原因を調べ、直せないときだけ報告してください。

## 7. あとは github スキルに従う

Git と GitHub の操作は、github スキルに従ってください。最初にコミットする前に、次の項を必ず読んでください。

- 最新の規約を優先するでは、メモリや過去の会話より最新のスキルを優先します。
- 開始前では、git hook を有効にします。
- author と committer では、コミットが誰のものか正しく記録されるようアドレスを確認します。

ロールバック不可能な作業のみ確認を行う。ビルドステップがデプロイを含む場合などに注意し、意図せぬ変更によるダウンタイムを発生させないように心がけつつ、コンテキスト的に、自律的な作業を求められている・包括的な許可を与えられていると判断できる場合は作業を継続する。
