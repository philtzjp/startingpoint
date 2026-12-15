import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { describe, expect, it } from "vite-plus/test";

import { loadSpec, main } from "../repository.ts";
import { checkRepository } from "./check.ts";
import type { Result } from "./check.ts";
import type { Fetch } from "./visibility.ts";

const REPOSITORY_ROOT = new URL("../../../../", import.meta.url);

function canonicalHook(name: string): string {
  return readFileSync(new URL(`.vite-hooks/${name}`, REPOSITORY_ROOT), "utf8");
}

const SPEC = loadSpec();

function compliantFiles(): Record<string, string> {
  return {
    ".github/repository.yml": "category: typescript\nvisibility: private\n",
    ".github/workflows/ci.yml": [
      "name: ci",
      "on:",
      "  pull_request:",
      "    branches: [main]",
      "concurrency:",
      "  group: ci-${{ github.event.pull_request.number || github.ref }}",
      "  cancel-in-progress: true",
      "jobs:",
      "  verify:",
      `    uses: philtzjp/.github/.github/workflows/ts-ci.yml@${SPEC.reusable_ci.sha}`,
      "",
    ].join("\n"),
    ".gitignore": ".agents/skills/\n.claude/skills/\nskills-lock.json\nnode_modules/\n",
    "AGENTS.md": `## 開発ルール\n\n${SPEC.agents_md.pointer} を読む\n\n## コメント\n\n## デプロイ\n`,
    ".vite-hooks/commit-msg": canonicalHook("commit-msg"),
    ".vite-hooks/pre-commit": canonicalHook("pre-commit"),
    ".vite-hooks/pre-push": canonicalHook("pre-push"),
    "package.json": JSON.stringify({
      private: true,
      scripts: { build: "vp run -r build", skills: "vp dlx skills", prepare: "vp config" },
      devDependencies: {
        "vite-plus": "1.7.0",
        "@startingpoint/config": "https://example.com/config.tgz",
      },
      devEngines: { packageManager: { name: "pnpm", version: "12.29.0", onFail: "download" } },
      engines: { node: ">=26.13.1" },
    }),
    "pnpm-workspace.yaml": 'packages:\n  - "apps/*"\n  - "packages/*"\n',
    "vite.config.ts":
      'import { defineConfig } from "@startingpoint/config";\n\nexport default defineConfig();\n',
    "tsconfig.json": '{ "extends": "@startingpoint/config/tsconfig" }\n',
    ".fallowrc.jsonc": '{\n  "extends": "npm:@startingpoint/config/fallow.jsonc",\n}\n',
    "apps/web/package.json": JSON.stringify({
      name: "@sample/web",
      private: true,
      scripts: {
        dev: "vp dev",
        "deploy:production": "startingpoint-require-ci && wrangler deploy",
      },
      dependencies: { "@sample/core": "workspace:*", hono: "4.13.26" },
    }),
    "apps/web/src/user-profile.ts": "export {};\n",
    "packages/core/package.json": JSON.stringify({ name: "@sample/core", private: true }),
  };
}

function writeRepository(files: Record<string, string | undefined>): string {
  const root = mkdtempSync(join(tmpdir(), "check-repository-"));
  for (const [path, content] of Object.entries(files)) {
    if (content !== undefined) {
      mkdirSync(dirname(join(root, path)), { recursive: true });
      writeFileSync(join(root, path), content);
    }
  }
  return root;
}

const offline: Fetch = () => Promise.reject(new Error("offline"));

type RunOptions = {
  env?: Record<string, string | undefined>;
  today?: string;
  fetcher?: Fetch;
};

function run(
  overrides: Record<string, string | undefined> = {},
  options: RunOptions = {},
): Promise<Result> {
  const root = writeRepository({ ...compliantFiles(), ...overrides });
  return checkRepository({
    root,
    spec: SPEC,
    env: options.env ?? { GITHUB_REPOSITORY: "philtzjp/sample" },
    today: options.today ?? "2026-12-14",
    fetcher: options.fetcher ?? offline,
  });
}

function rulesOf(result: Result): string[] {
  return result.findings.filter((f) => f.exempted === undefined).map((f) => `${f.level}:${f.rule}`);
}

function io(cwd: string, now = "2026-12-14T00:00:00Z") {
  const output: string[] = [];
  return {
    output,
    io: {
      cwd,
      env: { GITHUB_REPOSITORY: "philtzjp/sample" },
      now: new Date(now),
      fetcher: offline,
      write: (text: string) => output.push(text),
    },
  };
}

function packageJson(changes: Record<string, unknown>): string {
  return JSON.stringify({ ...JSON.parse(compliantFiles()["package.json"] ?? "{}"), ...changes });
}

function webPackage(
  scripts: Record<string, string>,
  dependencies: Record<string, string> = {},
): string {
  return JSON.stringify({ name: "@sample/web", private: true, scripts, dependencies });
}

describe("checkRepository", () => {
  it("finds nothing in a repository that follows every rule", async () => {
    const result = await run();

    expect(result.findings).toEqual([]);
    expect(result.name).toBe("sample");
    expect(result.settings.category).toBe("typescript");
  });

  it("warns when .github/repository.yml is missing and keeps checking", async () => {
    const result = await run({ ".github/repository.yml": undefined });

    expect(rulesOf(result)).toEqual(["warning:repository-file"]);
    expect(result.settings.visibility).toBeUndefined();
  });

  it("reports invalid settings as errors", async () => {
    const result = await run({
      ".github/repository.yml": [
        "category: website",
        "visibility: internal",
        "owner: someone",
        "exemptions:",
        "  - rule: no-such-rule",
        "    reason: test",
        "    expires: 2027-01-01",
        "  - rule: readme",
        "    reason: test",
        "scripts:",
        "  - name: lint",
        "",
      ].join("\n"),
    });

    const messages = result.findings.filter((f) => f.level === "error").map((f) => f.message);
    expect(messages).toHaveLength(6);
    expect(messages.join("\n")).toContain("expires");
    expect(messages.join("\n")).toContain("category");
    expect(messages.join("\n")).toContain("visibility");
    expect(messages.join("\n")).toContain("owner");
    expect(messages.join("\n")).toContain("no-such-rule");
    expect(messages.join("\n")).toContain("scripts[0]");
  });

  it("reports unreadable YAML as an error", async () => {
    const result = await run({ ".github/repository.yml": "category: [typescript\n" });

    expect(rulesOf(result)).toContain("error:repository-file");
  });

  it("rejects script names that pnpm runs instead of its built-in commands", async () => {
    const result = await run({
      "package.json": packageJson({ scripts: { deploy: "wrangler deploy", clean: "rm -rf dist" } }),
    });

    expect(rulesOf(result)).toEqual(["error:reserved-script-names", "error:reserved-script-names"]);
  });

  it("warns on script names outside the list unless they are declared with a reason", async () => {
    const files = { "apps/web/package.json": webPackage({ "db:migrate:local": "x", lint: "x" }) };
    const warned = await run(files);
    expect(rulesOf(warned)).toEqual(["warning:script-names", "warning:script-names"]);

    const declared = await run({
      ...files,
      ".github/repository.yml":
        "category: typescript\nvisibility: private\nscripts:\n  - name: db:migrate:local\n    reason: D1 を手元に作る\n  - name: lint\n    reason: test\n",
    });
    expect(rulesOf(declared)).toEqual([]);
  });

  it("suggests deploy:production for ship", async () => {
    const result = await run({
      "apps/web/package.json": webPackage({ ship: "startingpoint-require-ci" }),
    });

    expect(rulesOf(result)).toEqual(["warning:script-names"]);
    expect(result.findings[0]?.message).toContain("deploy:production");
  });

  it("adds the category's script names", async () => {
    const files = {
      ".github/repository.yml": "category: swift\nvisibility: private\n",
      "apps/web/package.json": webPackage({ start: "open build/app" }),
    };
    expect(rulesOf(await run(files))).toEqual([]);

    const rust = await run({
      ...files,
      ".github/repository.yml": "category: rust\nvisibility: private\n",
    });
    expect(rulesOf(rust)).toEqual(["warning:script-names"]);
  });

  it("requires deploy:production to start with the CI guard and to stay out of the root", async () => {
    const result = await run({
      "package.json": packageJson({ scripts: { "deploy:production": "startingpoint-require-ci" } }),
      "apps/web/package.json": webPackage({ "deploy:production": "wrangler deploy" }),
    });

    expect(rulesOf(result)).toEqual([
      "warning:script-names",
      "warning:production-script",
      "warning:production-script",
    ]);
  });

  it("requires exact dependency versions except protocols and URLs", async () => {
    const result = await run({
      "apps/web/package.json": webPackage(
        {},
        {
          a: "^1.0.0",
          b: "~1.0.0",
          c: ">=1",
          d: "latest",
          e: "workspace:*",
          f: "catalog:",
          g: "https://example.com/g.tgz",
          h: "npm:other@2.0.0",
          i: "npm:other@^2.0.0",
          j: "1.2.3-beta.1",
        },
      ),
    });

    const flagged = result.findings.map((f) => f.message.split(" ")[0]);
    expect(flagged).toEqual(["a", "b", "c", "d", "i"]);
  });

  it("flags packageManager unless a tool that needs it is installed", async () => {
    const withField = await run({
      "package.json": packageJson({ packageManager: "pnpm@12.29.0" }),
    });
    expect(rulesOf(withField)).toEqual(["warning:package-manager"]);

    const withTurbo = await run({
      "package.json": packageJson({
        packageManager: "pnpm@12.29.0",
        devDependencies: { turbo: "2.10.0" },
      }),
    });
    expect(rulesOf(withTurbo)).toEqual(["warning:forbidden-tools"]);
  });

  it("checks the pnpm and Node versions", async () => {
    const result = await run({
      "package.json": packageJson({
        devEngines: { packageManager: { name: "pnpm", version: "11.0.0" } },
        engines: { node: ">=24" },
      }),
    });

    expect(rulesOf(result)).toEqual(["warning:package-manager", "warning:node-version"]);
  });

  it("requires package names scoped by the repository name", async () => {
    const result = await run({
      "packages/core/package.json": JSON.stringify({ name: "@philtz/core" }),
    });

    expect(rulesOf(result)).toEqual(["warning:package-names"]);
  });

  it("checks AGENTS.md, CLAUDE.md and .gitignore", async () => {
    const result = await run({
      "AGENTS.md": "## 開発ルール\n",
      "CLAUDE.md": "@AGENTS.md\n",
      ".gitignore": "node_modules/\n.agents/skills/*\n",
    });

    expect(rulesOf(result)).toEqual([
      "warning:agents-md",
      "warning:agents-md",
      "warning:agents-md",
      "warning:claude-md",
      "warning:gitignore-skills",
      "warning:gitignore-skills",
    ]);
  });

  it("forbids README.md in private repositories and requires README.md and LICENSE in public ones", async () => {
    expect(rulesOf(await run({ "README.md": "# sample\n" }))).toEqual(["warning:readme"]);

    const publicFiles = { ".github/repository.yml": "category: typescript\nvisibility: public\n" };
    expect(rulesOf(await run(publicFiles))).toEqual(["warning:readme", "warning:license"]);
    expect(
      rulesOf(await run({ ...publicFiles, "README.md": "# sample\n", LICENSE: "MIT\n" })),
    ).toEqual([]);
  });

  it("allows Markdown only in the listed places", async () => {
    const result = await run({
      "docs/design.md": "x",
      ".github/pull_request_template.md": "x",
      ".agents/skills/local/SKILL.md": "x",
      "apps/web/content/post.md": "x",
    });

    expect(result.findings.map((f) => f.path)).toEqual(["docs/design.md"]);
  });

  it("skips Markdown and file names for content repositories", async () => {
    const result = await run({
      ".github/repository.yml": "category: content\nvisibility: private\n",
      "notes/Session Log.md": "x",
      "apps/web/src/userProfile.ts": "x",
    });

    expect(rulesOf(result)).toEqual([]);
  });

  it("checks the workflows", async () => {
    const result = await run({
      ".github/workflows/ci.yml": [
        "on: push",
        "jobs:",
        "  test:",
        "    uses: philtzjp/.github/.github/workflows/ts-ci.yml@ab62bd7a4fc5c45cd3a86d074f313d15fe5f0347",
        "",
      ].join("\n"),
      ".github/workflows/deploy.yml": [
        "on:",
        "  push:",
        "    branches: [main]",
        "  workflow_dispatch:",
        "jobs:",
        "  deploy:",
        "    steps:",
        "      - uses: actions/checkout@v7",
        "      - uses: voidzero-dev/setup-vp@12ac3887d08942687c0a9b09c59b320aacd7bf11",
        "      - uses: ./.github/actions/local",
        "",
      ].join("\n"),
    });

    expect(rulesOf(result)).toEqual([
      "warning:pull-request-ci",
      "warning:actions-pinned",
      "warning:actions-pinned",
      "warning:actions-current",
      "warning:actions-current",
      "warning:release-workflows",
      "warning:release-workflows",
      "warning:release-workflows",
      "warning:reusable-ci-version",
      "warning:ci-workflow",
      "warning:ci-workflow",
      "warning:ci-workflow",
      "warning:ci-workflow",
    ]);
  });

  it("treats workflows that run deploy:production as release workflows", async () => {
    const result = await run({
      ".github/workflows/web.yml":
        "on: [push, workflow_dispatch]\njobs:\n  a:\n    if: github.ref == 'refs/heads/main'\n    timeout-minutes: 15\n    steps:\n      - run: pnpm run deploy:production\n",
    });

    expect(rulesOf(result)).toEqual(["warning:release-workflows"]);
  });

  it("does not treat dry-run commands in pull request CI as release workflows", async () => {
    const result = await run({
      ".github/workflows/ci.yml": [
        "name: ci",
        "on:",
        "  pull_request:",
        "    branches: [main]",
        "concurrency:",
        "  group: ci-${{ github.event.pull_request.number || github.ref }}",
        "  cancel-in-progress: true",
        "jobs:",
        "  verify:",
        "    steps:",
        "      - run: pnpm exec wrangler deploy --dry-run --outdir out",
        "      - run: |",
        "          pnpm exec wrangler deploy \\",
        "            --dry-run",
        "",
      ].join("\n"),
    });

    expect(rulesOf(result)).toEqual([]);
  });

  it("treats pull request workflows that deploy without dry-run as release workflows", async () => {
    const result = await run({
      ".github/workflows/ci.yml": [
        "name: ci",
        "on:",
        "  pull_request:",
        "    branches: [main]",
        "concurrency:",
        "  group: ci-${{ github.event.pull_request.number || github.ref }}",
        "  cancel-in-progress: true",
        "jobs:",
        "  verify:",
        "    steps:",
        "      - run: pnpm exec wrangler deploy --dry-run --outdir out",
        "      - run: pnpm exec wrangler deploy",
        "",
      ].join("\n"),
    });

    expect(rulesOf(result)).toEqual([
      "warning:release-workflows",
      "warning:release-workflows",
      "warning:release-workflows",
      "warning:release-workflows",
    ]);
  });

  it("checks the hooks", async () => {
    const result = await run({
      ".vite-hooks/commit-msg": "exit 0\n",
      ".vite-hooks/pre-push": undefined,
    });

    expect(rulesOf(result)).toEqual([
      "warning:commit-msg-hook",
      "warning:git-hooks",
      "warning:git-hooks",
    ]);
  });

  it("checks the shared configuration files", async () => {
    const result = await run({
      "vite.config.ts":
        'import { defineConfig } from "vite-plus";\nexport default defineConfig({});\n',
      "tsconfig.json": '{ "extends": "./packages/tsconfig/base.json" }\n',
      "packages/tsconfig/base.json": "{}\n",
      ".fallowrc.jsonc": "{}\n",
    });

    expect(rulesOf(result)).toEqual([
      "warning:vite-config",
      "warning:tsconfig",
      "warning:tsconfig",
      "warning:fallow-config",
    ]);
  });

  it("skips package rules when there is no package.json", async () => {
    const result = await run({
      ".github/repository.yml": "category: rust\nvisibility: private\n",
      "package.json": undefined,
      "vite.config.ts": undefined,
      "tsconfig.json": undefined,
      ".fallowrc.jsonc": undefined,
      "src/main_window.rs": "x",
    });

    expect(rulesOf(result)).toEqual([]);
  });

  it("silences findings with a valid exemption and limits it to the given paths", async () => {
    const files = { "docs/design.md": "x", "docs/other.md": "x" };
    const settings = (expires: string) =>
      `category: typescript\nvisibility: private\nexemptions:\n  - rule: markdown-files\n    kind: migration\n    reason: 移行中\n    expires: ${expires}\n    paths: [docs/design.md]\n`;

    const exempted = await run({ ...files, ".github/repository.yml": settings("2027-01-31") });
    expect(rulesOf(exempted)).toEqual(["warning:markdown-files"]);
    expect(exempted.findings.find((f) => f.path === "docs/design.md")?.exempted).toBe("移行中");

    const expired = await run({ ...files, ".github/repository.yml": settings("2026-12-13") });
    expect(rulesOf(expired)).toEqual([
      "error:repository-file",
      "warning:markdown-files",
      "warning:markdown-files",
    ]);
  });

  it("compares the declared visibility with GitHub only in CI", async () => {
    const calls: string[] = [];
    const notFound = (url: string) => {
      calls.push(url);
      return Promise.resolve(new Response("", { status: 404 }));
    };
    const publicFiles = {
      ".github/repository.yml": "category: typescript\nvisibility: public\n",
      "README.md": "x",
      LICENSE: "x",
    };

    expect(rulesOf(await run(publicFiles, { fetcher: notFound }))).toEqual([]);
    expect(calls).toEqual([]);

    const env = { CI: "true", GITHUB_REPOSITORY: "philtzjp/sample" };
    expect(rulesOf(await run(publicFiles, { env, fetcher: notFound }))).toEqual([
      "warning:visibility",
    ]);
    expect(calls).toEqual(["https://api.github.com/repos/philtzjp/sample"]);
  });

  it("uses the visibility from GitHub when the settings file is missing", async () => {
    const fetcher = () => Promise.resolve(Response.json({ private: false }));
    const result = await run(
      { ".github/repository.yml": undefined, "README.md": "x", LICENSE: "x" },
      { env: { CI: "true", GITHUB_REPOSITORY: "philtzjp/sample" }, fetcher },
    );

    expect(result.settings.visibility).toBe("public");
    expect(rulesOf(result)).toEqual(["warning:repository-file"]);
  });

  it("ignores GitHub when it cannot answer", async () => {
    const env = { CI: "true", GITHUB_REPOSITORY: "philtzjp/sample" };
    const limited = () => Promise.resolve(new Response("", { status: 403 }));

    expect(rulesOf(await run({}, { env, fetcher: limited }))).toEqual([]);
    expect(rulesOf(await run({}, { env }))).toEqual([]);
  });
});

describe("rules added in 0.3.0", () => {
  it("checks the wrangler settings", async () => {
    const result = await run({
      "apps/web/wrangler.jsonc":
        '{\n  // comment\n  "name": "x",\n  "main": "src/index.ts",\n  "compatibility_date": "2026-01-01",\n}\n',
      "packages/db/wrangler.jsonc": '{ "name": "db" }',
      "apps/api/wrangler.jsonc": JSON.stringify({
        main: "src/index.ts",
        compatibility_date: "2026-12-01",
        workers_dev: false,
        observability: { enabled: true },
      }),
    });

    expect(result.findings.filter((f) => f.exempted === undefined).map((f) => f.message)).toEqual([
      "observability.enabled を true にしてください。",
      "workers_dev を false にしてください。",
      "compatibility_date を 2026-06-14 以降にしてください。",
    ]);
  });

  it("checks the shared dependency versions everywhere, with the allowed alternatives", async () => {
    const result = await run({
      "apps/web/package.json": webPackage({}, { typescript: "6.0.3", "vue-tsc": "3.4.1" }),
      "packages/core/package.json": JSON.stringify({
        name: "@sample/core",
        devDependencies: { typescript: "6.0.3", hono: "5.0.2", zod: "4.4.3" },
      }),
      "tools/gui/package.json": JSON.stringify({ devDependencies: { vite: "^6.3.5" } }),
      "pnpm-workspace.yaml":
        'packages:\n  - "apps/*"\n  - "packages/*"\ncatalog:\n  wrangler: 4.100.0\n',
    });

    expect(rulesOf(result)).toEqual([
      "warning:exact-versions",
      "warning:dependency-versions",
      "warning:dependency-versions",
      "warning:dependency-versions",
      "warning:dependency-versions",
    ]);
    expect(result.findings.map((f) => f.path)).toEqual([
      "tools/gui/package.json",
      "packages/core/package.json",
      "packages/core/package.json",
      "tools/gui/package.json",
      "pnpm-workspace.yaml",
    ]);
  });

  it("requires relaxed compiler options to be declared with the option names", async () => {
    const files = {
      "apps/web/tsconfig.json":
        '{ "extends": "../../tsconfig.json", "compilerOptions": { "noUnusedLocals": false, "strict": true, "exactOptionalPropertyTypes": false } }',
    };
    const found = await run(files);
    expect(found.findings.map((f) => f.option)).toEqual([
      "exactOptionalPropertyTypes",
      "noUnusedLocals",
    ]);

    const declared = await run({
      ...files,
      ".github/repository.yml":
        "category: typescript\nvisibility: private\nexemptions:\n  - rule: tsconfig-strictness\n    kind: migration\n    reason: x\n    expires: 2027-03-01\n    options: [noUnusedLocals]\n",
    });
    expect(declared.findings.filter((f) => f.exempted === undefined).map((f) => f.option)).toEqual([
      "exactOptionalPropertyTypes",
    ]);
  });

  it("requires fallow baselines to be declared and not to grow against main", async () => {
    const baseline = (groups: number) =>
      JSON.stringify({ kind: "dupes", scope_reasons: [], clone_groups: Array(groups).fill({}) });
    const files = {
      ".config/fallow/dupes-baseline.json": baseline(3),
      ".github/repository.yml":
        "category: typescript\nvisibility: private\nexemptions:\n  - rule: fallow-baseline\n    kind: migration\n    reason: x\n    expires: 2027-03-01\n    paths: [.config/fallow/*]\n",
    };
    const env = {
      CI: "true",
      GITHUB_REPOSITORY: "philtzjp/sample",
      GITHUB_TOKEN: "t",
      GITHUB_BASE_REF: "main",
    };
    const calls: string[] = [];
    const fetcher: Fetch = (url) => {
      calls.push(url);
      return Promise.resolve(
        url.includes("/contents/") ? new Response(baseline(2)) : Response.json({ private: true }),
      );
    };

    expect(rulesOf(await run({ ...files, ".github/repository.yml": undefined }))).toEqual([
      "warning:repository-file",
      "warning:fallow-baseline",
    ]);
    expect(rulesOf(await run(files))).toEqual([]);
    expect(rulesOf(await run(files, { env, fetcher }))).toEqual(["warning:fallow-baseline"]);
    expect(calls).toContain(
      "https://api.github.com/repos/philtzjp/sample/contents/.config/fallow/dupes-baseline.json?ref=main",
    );
  });

  it("checks the order, headings, phrases and length of AGENTS.md", async () => {
    const pointer = SPEC.agents_md.pointer;
    const result = await run({
      "AGENTS.md": [
        "# Title",
        "## コメント",
        "## 開発ルール",
        pointer,
        "## デプロイ",
        "理由はコミットメッセージの本文に書きます。",
        ...Array.from({ length: SPEC.agents_md.max_lines }, () => "x"),
      ].join("\n"),
    });

    expect(result.findings.map((f) => f.message)).toEqual([
      "最初の節を ## 開発ルール、## コメント、## デプロイ の順にしてください。",
      "# の見出しを使わず、節は ## にしてください。",
      "「コミットメッセージの本文」を消してください。コミットメッセージは 1 行だけにし、本文を書かない。理由は PR の本文に書く",
      `${SPEC.agents_md.max_lines + 6} 行あります。${SPEC.agents_md.max_lines} 行までにし、記録は Git の履歴と PR に、仕様はコードに置いてください。`,
    ]);
  });

  it("guards release jobs by main, an Environment or a guarded job they need", async () => {
    const result = await run({
      ".github/workflows/release.yml": [
        "on: workflow_dispatch",
        "jobs:",
        "  build:",
        "    runs-on: ubuntu-latest",
        "    timeout-minutes: 10",
        "    if: github.ref == 'refs/heads/main'",
        "  publish:",
        "    needs: build",
        "    runs-on: ubuntu-latest",
        "    timeout-minutes: 10",
        "  sign:",
        "    environment: release",
        "    runs-on: ubuntu-latest",
        "  other:",
        "    runs-on: ubuntu-latest",
        "    timeout-minutes: 10",
        "  reusable:",
        `    uses: philtzjp/.github/.github/workflows/xcode-cloud.yml@${SPEC.reusable_ci.sha}`,
        "    with:",
        "      environment: xcode-cloud",
        "",
      ].join("\n"),
    });

    expect(result.findings.map((f) => f.message)).toEqual([
      "ジョブ sign に timeout-minutes を付けてください。",
      "ジョブ other に if: github.ref == 'refs/heads/main' を付けるか、deployment_branches を main にした Environment を使ってください。",
    ]);
  });

  it("requires a declared exemption to turn the tests off in CI", async () => {
    const ci =
      (compliantFiles()[".github/workflows/ci.yml"] ?? "") + "    with:\n      run-test: false\n";
    expect(rulesOf(await run({ ".github/workflows/ci.yml": ci }))).toEqual(["warning:ci-tests"]);
  });

  it("checks the kinds and the dates of exemptions", async () => {
    const exemption = (kind: string, expires: string) =>
      `  - rule: readme\n    kind: ${kind}\n    reason: x\n    expires: ${expires}\n`;
    const settings = (...entries: string[]) =>
      `category: typescript\nvisibility: private\nexemptions:\n${entries.join("")}`;

    const result = await run({
      ".github/repository.yml": settings(
        exemption("vendored", "permanent"),
        exemption("migration", "permanent"),
        exemption("unknown", "2027-01-01"),
        exemption("migration", "2027-07-01"),
        exemption("other", "2027-01-10"),
        exemption("other", "2027-06-01"),
      ),
    });

    expect(result.findings.map((f) => `${f.level}:${f.message}`)).toEqual([
      "error:exemptions[1] の expires を permanent にできるのは kind が vendored, notice, generated のときだけです。",
      "error:exemptions[2] の kind は vendored, notice, generated, migration, other のどれかにしてください。",
      "warning:readme の例外の期限 2027-07-01 は、kind migration の上限の 6 か月より先です。2027-06-14 までにしてください。",
      "warning:readme の例外の期限 2027-01-10 が近づいています。直すか、理由を見直して期限を延ばしてください。",
    ]);
  });
});

describe("main", () => {
  it("prints JSON and fails on warnings with --strict", async () => {
    const root = writeRepository({ ...compliantFiles(), "docs/a.md": "x" });
    const { io: plain } = io(root);
    expect(await main([], plain)).toBe(0);

    const { io: strict, output } = io(root);
    expect(await main(["--json", "--strict"], strict)).toBe(1);
    const report = JSON.parse(output.join("")) as {
      counts: { warning: number };
      findings: unknown[];
    };
    expect(report.counts.warning).toBe(1);
    expect(report.findings).toHaveLength(1);
  });

  it("prints the report and exits zero when there are only warnings", async () => {
    const root = writeRepository({ ...compliantFiles(), "CLAUDE.md": "x" });
    const { io: context, output } = io(root);

    expect(await main([], context)).toBe(0);
    expect(output.join("")).toContain(
      "sample の構成の確認 (category: typescript, visibility: private)",
    );
    expect(output.join("")).toContain("warning claude-md");
    expect(output.join("")).toContain("error 0 件、warning 1 件、例外 0 件");
  });

  it("exits non-zero when there is an error", async () => {
    const root = writeRepository({
      ...compliantFiles(),
      "package.json": JSON.stringify({ scripts: { deploy: "x" } }),
    });
    const { io: context } = io(root);

    expect(await main([], context)).toBe(1);
  });

  it("exits non-zero when an exemption has expired", async () => {
    const root = writeRepository({
      ...compliantFiles(),
      ".github/repository.yml":
        "category: typescript\nvisibility: private\nexemptions:\n  - rule: readme\n    kind: other\n    reason: x\n    expires: 2026-12-01\n",
    });
    const { io: context, output } = io(root);

    expect(await main([], context)).toBe(1);
    expect(output.join("")).toContain("2026-12-01");
  });

  it("reads the directory given as an argument and limits each rule to ten lines unless --all is given", async () => {
    const markdown = Object.fromEntries(
      Array.from({ length: 12 }, (_, i) => [`docs/n${i}.md`, "x"]),
    );
    const root = writeRepository({ ...compliantFiles(), ...markdown });
    const { io: limited, output: short } = io("/");
    await main([root], limited);
    const { io: everything, output: long } = io("/");
    await main([root, "--all"], everything);

    expect(short.join("").match(/warning markdown-files/g)).toHaveLength(10);
    expect(short.join("")).toContain("markdown-files はほかに 2 件あります。");
    expect(long.join("").match(/warning markdown-files/g)).toHaveLength(12);
  });
});
