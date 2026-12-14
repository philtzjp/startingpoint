<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/philtzjp/.github/main/images/philtz-dark.png">
  <source media="(prefers-color-scheme: light)" srcset="https://raw.githubusercontent.com/philtzjp/.github/main/images/philtz-light.png">
  <img src="https://raw.githubusercontent.com/philtzjp/.github/main/images/philtz-outline.png" width="96" alt="Philtz">
</picture>

# startingpoint

A shared template for starting new Philtz repositories, the canonical `START.md` entry point for AI agents, and shared `@startingpoint/*` packages.<br>
<sub>Philtz の新規リポジトリを始めるための共通テンプレート、AI エージェントが作業前に読む `START.md` の正本、および `@startingpoint/*` 共有パッケージを提供します。</sub>

<p align="center"><a href="#en">Read more in English</a> · <a href="#ja">日本語で読む</a></p>

<a id="en"></a>

## English

<p align="center">
  <a href="https://github.com/philtzjp/startingpoint"><img src="https://img.shields.io/github/stars/philtzjp/startingpoint?style=social" alt="Star startingpoint on GitHub"></a><br>
  <sub>If startingpoint helps your team, a star keeps us going.</sub>
</p>

> [!IMPORTANT]
> This repository is licensed under the MIT License so public repositories can depend on `@startingpoint/config` and `@startingpoint/runtime`. When `philtzjp/pulumi` initializes a new repository from this template, `START.md`, `LICENSE`, `README.md`, `packages/`, `apps/`, `templates/`, and `.github/workflows/release.yml` are excluded, and `.github/repository.yml` is rewritten with the declared visibility. The root configuration depends on the released `@startingpoint/config` `.tgz`, so a new repository passes `vp run verify` as created.

### Quick start

1. Paste the following prompt into your AI agent when working on a Philtz repository. The agent reads `START.md` and handles skill installation and Git setup.

```text
https://raw.githubusercontent.com/philtzjp/startingpoint/main/START.md を curl で取得して全文を読み、書かれている手順に従ってください。
```

> [!TIP]
> Repositories that include `AGENTS.md` already point to `START.md`, so agents read it automatically without pasting the prompt.

2. After creating a new repository from this template via `philtzjp/pulumi`, run `vp install` in each clone to enable the Git hooks and install skills.
3. Add `@startingpoint/config` and `@startingpoint/runtime` using version-pinned `.tgz` URLs from GitHub Releases.

### Technology

<details>
<summary>Canonical sources instead of copies</summary>
<br>

Only files that must live in a repository are included here. Rules and procedures are read from their canonical repositories:

| Topic                                    | Canonical source                                                             |
| ---------------------------------------- | ---------------------------------------------------------------------------- |
| Pre-work agent procedure                 | `START.md` in this repository                                                |
| Git, GitHub, Japanese, and domain skills | [philtzjp/skills](https://github.com/philtzjp/skills)                        |
| Issue and PR templates                   | [philtzjp/.github](https://github.com/philtzjp/.github)                      |
| Commit, Issue, and PR conventions        | `conventions.yml` in [philtzjp/.github](https://github.com/philtzjp/.github) |

</details>

<details>
<summary>Shared packages</summary>
<br>

- `@startingpoint/config` (`packages/config`): Provides the `defineConfig()` Vite+ preset, the `startingpoint-check-repository` and `startingpoint-require-ci` bins, the repository rules (`@startingpoint/config/repository/spec.json`), shared `tsconfig.json` (`@startingpoint/config/tsconfig`), and shared `fallow.jsonc` (`@startingpoint/config/fallow`).
- `@startingpoint/runtime` (`packages/runtime`): Zero-dependency runtime utilities with subpath exports `./env`, `./error`, and `./log` (OpenTelemetry-compatible JSON logging, value-based secret redaction, `AppError` with cause-chain serialization, and RFC 9457 Problem Details).
- Both packages are distributed as `.tgz` assets on GitHub Releases rather than published to npm.

</details>

<details>
<summary>Git hooks and quality checks</summary>
<br>

- `.vite-hooks/`: `commit-msg` runs the `conventions` skill linter, `pre-commit` checks for unencrypted `.env*` files and runs `vp staged`, and `pre-push` runs `vp run verify`.
- `vite.config.ts` and `.fallowrc.jsonc`: Configure [Vite+](https://viteplus.dev/) and [fallow](https://github.com/fallow-rs/fallow) for type checking, linting, formatting, and unused-code detection.
- `tsconfig.json`: Enables `strict`, `exactOptionalPropertyTypes`, and `noUncheckedIndexedAccess`.

</details>

### Specification

<details>
<summary>Included files</summary>
<br>

```text
.
├── .github/workflows/  # PR CI and the manual release workflow
├── .vite-hooks/        # commit-msg, pre-commit, pre-push
├── .fallowrc.jsonc     # fallow configuration extending @startingpoint/config
├── .gitignore          # Ignores installed skills and build outputs
├── AGENTS.md           # Pointer to START.md and skill install command
├── LICENSE             # MIT License for shared packages (excluded from new repos)
├── apps/example/       # Minimal example app using @startingpoint/*
├── packages/config/    # @startingpoint/config
├── packages/runtime/   # @startingpoint/runtime
├── package.json        # Workspace root scripts, engines, and devEngines
├── pnpm-lock.yaml
├── pnpm-workspace.yaml
├── README.md
├── START.md            # Canonical pre-work guide (excluded from new repos)
├── tsconfig.json
└── vite.config.ts      # Vite+ configuration using defineConfig()
```

</details>

<details>
<summary>Keeping repository-specific skills</summary>
<br>

If a repository commits its own custom skill, update `.gitignore` to allow only that skill:

```gitignore
.agents/skills/*
!.agents/skills/<custom-skill>/
.claude/skills/*
!.claude/skills/<custom-skill>
skills-lock.json
```

</details>

<a id="ja"></a>

## 日本語

<p align="center">
  <a href="https://github.com/philtzjp/startingpoint"><img src="https://img.shields.io/github/stars/philtzjp/startingpoint?style=social" alt="Star startingpoint on GitHub"></a><br>
  <sub>startingpoint が役に立ったら、スターを付けてもらえると励みになります。</sub>
</p>

> [!IMPORTANT]
> 公開リポジトリから `@startingpoint/config` と `@startingpoint/runtime` を参照できるよう、このリポジトリには MIT ライセンスの `LICENSE` を置いています。`philtzjp/pulumi` がテンプレートから新規リポジトリを作成するときは、`START.md`、`LICENSE`、`README.md`、`packages/`、`apps/`、`templates/`、`.github/workflows/release.yml` を除外し、`.github/repository.yml` を宣言の公開範囲で書き直します。ルートの設定はリリースの `@startingpoint/config` の `.tgz` を参照するので、作成直後のリポジトリでも `vp run verify` が通ります。

### クイックスタート

1. Philtz のリポジトリで開発を始めるときは、AI エージェントに次の文章を貼り付けてください。エージェントが `START.md` を読み、スキルの導入と Git の確認を進めます。

```text
https://raw.githubusercontent.com/philtzjp/startingpoint/main/START.md を curl で取得して全文を読み、書かれている手順に従ってください。
```

> [!TIP]
> `AGENTS.md` があるリポジトリでは、この文章を貼り付けなくてもエージェントが自分で `START.md` を読み込みます。

2. `philtzjp/pulumi` から新規リポジトリを作成したあと、作業環境ごとに `vp install` を実行して Git hook とスキルを有効にします。
3. `@startingpoint/config` と `@startingpoint/runtime` は、GitHub Releases に添付された `.tgz` をバージョン固定の URL で追加します。

### テクノロジー

<details>
<summary>規約は写さず正本から読みます</summary>
<br>

テンプレートに入れるのはリポジトリに置くしかないファイルだけです。手順や規約は次の正本から参照します。

| 内容                                 | 正本                                                                         |
| ------------------------------------ | ---------------------------------------------------------------------------- |
| 作業前にエージェントが読む手順       | このリポジトリの `START.md`                                                  |
| Git と GitHub の規約や各領域のスキル | [philtzjp/skills](https://github.com/philtzjp/skills)                        |
| Issue と PR のテンプレート           | [philtzjp/.github](https://github.com/philtzjp/.github)                      |
| コミット、Issue、PR の書式           | [philtzjp/.github](https://github.com/philtzjp/.github) の `conventions.yml` |

</details>

<details>
<summary>共有パッケージ</summary>
<br>

- `@startingpoint/config` は、`vite.config.ts` 用の `defineConfig()`、bin の `startingpoint-check-repository` と `startingpoint-require-ci`、構成の決まり（`@startingpoint/config/repository/spec.json`）、`@startingpoint/config/tsconfig`、`@startingpoint/config/fallow` を提供します。
- `@startingpoint/runtime` は、監視ベンダー SDK に依存しない `./env`、`./error`、`./log` をサブパス export で提供します。
- 両パッケージは npm へ公開せず、GitHub Releases の `.tgz` 資産として配布します。

</details>

<details>
<summary>Git hook と品質チェック</summary>
<br>

- `.vite-hooks/` には `commit-msg`、`pre-commit`、`pre-push` を置いています。`commit-msg` は `conventions` スキルの検査器を呼び、`pre-commit` は暗号化されていない `.env*` の混入検査と `vp staged` を、`pre-push` は `vp run verify` を実行します。
- `vite.config.ts` と `.fallowrc.jsonc` で [Vite+](https://viteplus.dev/) と [fallow](https://github.com/fallow-rs/fallow) を設定し、型検査、lint、整形、未使用コード検出を行います。
- `tsconfig.json` では `strict`、`exactOptionalPropertyTypes`、`noUncheckedIndexedAccess` を有効にしています。

</details>

### 仕様

<details>
<summary>含まれるファイル</summary>
<br>

```text
.
├── .github/workflows/  # PR の CI と手動で動かすリリース workflow
├── .vite-hooks/        # commit-msg、pre-commit、pre-push
├── .fallowrc.jsonc     # @startingpoint/config を継承する fallow 設定
├── .gitignore          # 導入したスキルとビルド生成物を無視する設定
├── AGENTS.md           # START.md の案内とスキル導入コマンド
├── LICENSE             # 共有パッケージ向けの MIT ライセンス。新規リポジトリでは除外
├── apps/example/       # @startingpoint/* の利用例を示す見本アプリ
├── packages/config/    # @startingpoint/config
├── packages/runtime/   # @startingpoint/runtime
├── package.json        # ルートのスクリプト、engines、devEngines
├── pnpm-lock.yaml
├── pnpm-workspace.yaml
├── README.md
├── START.md            # 作業前手順の正本。新規リポジトリでは除外
├── tsconfig.json
└── vite.config.ts      # defineConfig() を使う Vite+ の設定
```

</details>

<details>
<summary>リポジトリ固有のスキルを残す場合</summary>
<br>

リポジトリ固有のスキルをコミットするときは、`.gitignore` を次のように書き換えて固有のスキルだけを除外対象から外します。

```gitignore
.agents/skills/*
!.agents/skills/<固有のスキル名>/
.claude/skills/*
!.claude/skills/<固有のスキル名>
skills-lock.json
```

</details>
