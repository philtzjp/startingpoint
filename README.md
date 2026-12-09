<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/philtzjp/.github/main/images/philtz-dark.png">
  <source media="(prefers-color-scheme: light)" srcset="https://raw.githubusercontent.com/philtzjp/.github/main/images/philtz-light.png">
  <img src="https://raw.githubusercontent.com/philtzjp/.github/main/images/philtz-outline.png" width="96" alt="Philtz">
</picture>

# startingpoint

A shared template for starting new Philtz repositories, and the canonical `START.md` entry point for AI agents.<br>
<sub>Philtz の新規リポジトリを始めるための共通テンプレートと、AI エージェントが作業前に読む `START.md` の正本です。</sub>

<p align="center"><a href="#en">Read more in English</a> · <a href="#ja">日本語で読む</a></p>

<a id="en"></a>

## English

<p align="center">
  <a href="https://github.com/philtzjp/startingpoint"><img src="https://img.shields.io/github/stars/philtzjp/startingpoint?style=social" alt="Star startingpoint on GitHub"></a><br>
  <sub>If startingpoint helps your team, a star keeps us going.</sub>
</p>

> [!IMPORTANT]
> This template intentionally omits a `LICENSE` file so new repositories do not inherit an unintended license. Choose and add the appropriate license in each destination repository.

### Quick start

1. Paste the following prompt into your AI agent when working on a Philtz repository. The agent reads `START.md` and handles skill installation and Git setup.

```text
https://raw.githubusercontent.com/philtzjp/startingpoint/main/START.md を curl で取得して全文を読み、書かれている手順に従ってください。
```

> [!TIP]
> Repositories that include `AGENTS.md` already point to `START.md`, so agents read it automatically without pasting the prompt.

2. After creating a new repository from this template via `philtzjp/pulumi`, run `vp install` in each clone to enable the Git hooks and install skills.
3. Add task-specific skills with `-s <skill>` in the `skills` script of `package.json`, and add repository-specific rules below the guide in `AGENTS.md`.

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
├── .vite-hooks/        # commit-msg, pre-commit, pre-push
├── .fallowrc.jsonc     # fallow configuration
├── .gitignore          # Ignores installed skills
├── AGENTS.md           # Pointer to START.md and skill install command
├── package.json        # skills, postinstall, and prepare scripts
├── pnpm-lock.yaml
├── README.md
├── START.md            # Canonical pre-work guide (not copied into new repos)
├── tsconfig.json
└── vite.config.ts      # Vite+ configuration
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
> このテンプレートには `LICENSE` ファイルを含めていません。テンプレートから作成したリポジトリへ意図しないライセンスが付くのを防ぐためです。適用するライセンスと権利表示は作成先のリポジトリで明示してください。

### クイックスタート

1. Philtz のリポジトリで開発を始めるときは、AI エージェントに次の文章を貼り付けてください。エージェントが `START.md` を読み、スキルの導入と Git の確認を進めます。

```text
https://raw.githubusercontent.com/philtzjp/startingpoint/main/START.md を curl で取得して全文を読み、書かれている手順に従ってください。
```

> [!TIP]
> `AGENTS.md` があるリポジトリでは、この文章を貼り付けなくてもエージェントが自分で `START.md` を読み込みます。

2. `philtzjp/pulumi` から新規リポジトリを作成したあと、作業環境ごとに `vp install` を実行して Git hook とスキルを有効にします。
3. 必要なスキルは `package.json` の `skills` に `-s <スキル名>` を追加し、リポジトリ固有の規約は `AGENTS.md` の案内の下に追記します。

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
├── .vite-hooks/        # commit-msg、pre-commit、pre-push
├── .fallowrc.jsonc     # fallow の設定
├── .gitignore          # 導入したスキルを無視する設定
├── AGENTS.md           # START.md の案内とスキル導入コマンド
├── package.json        # skills、postinstall、prepare スクリプト
├── pnpm-lock.yaml
├── README.md
├── START.md            # 作業前手順の正本。新規リポジトリへは写さない
├── tsconfig.json
└── vite.config.ts      # Vite+ の設定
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
