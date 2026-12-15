import { defineConfig as defineVitePlusConfig } from "vite-plus";
import { describe, expect, it } from "vite-plus/test";

import { defineConfig, philtz } from "./index.ts";

describe("defineConfig", () => {
  it("returns default Vite+ configuration when called without overrides", () => {
    const config = defineConfig();

    expect(config.staged).toEqual({ "*": "vp check --fix" });
    expect(config.run?.tasks).toEqual({
      check: "vp check",
      fallow: "fallow",
      repository: { command: "startingpoint-check-repository", cache: false },
      verify: { command: [], dependsOn: ["check", "fallow", "repository"] },
    });
    expect(config.fmt).toEqual({
      printWidth: 100,
      tabWidth: 2,
      useTabs: false,
      semi: true,
      singleQuote: false,
      trailingComma: "all",
      sortImports: true,
      sortPackageJson: true,
    });
    expect(config.lint?.options).toEqual({ typeAware: true, typeCheck: true });
    expect(config.lint?.plugins).toEqual(["import", "typescript"]);
    expect(config.lint?.jsPlugins).toEqual([
      { name: "no-comments", specifier: "eslint-plugin-no-comments" },
      { name: "startingpoint", specifier: "@startingpoint/config/lint" },
    ]);
    expect(config.lint?.rules).toMatchObject({
      "typescript/consistent-type-imports": [
        "error",
        {
          prefer: "type-imports",
          fixStyle: "separate-type-imports",
          disallowTypeAnnotations: false,
        },
      ],
      "import/consistent-type-specifier-style": ["error", "prefer-top-level"],
      "startingpoint/import-extension": "error",
      "startingpoint/snake-case-locals": "error",
    });
    expect(config.lint?.rules?.["no-comments/disallowComments"]).toBeDefined();
  });

  it("rejects formatter settings other than ignorePatterns", () => {
    expect(() => defineConfig({ fmt: { semi: false, tabWidth: 4 } })).toThrow("semi, tabWidth");
    expect(defineConfig({ fmt: { ignorePatterns: ["generated/**"] } }).fmt?.ignorePatterns).toEqual(
      ["generated/**"],
    );
  });

  it("does not define default tasks named after pnpm built-in commands", () => {
    const names = Object.keys(defineConfig().run?.tasks ?? {});

    for (const reserved of ["deploy", "clean", "setup", "rebuild", "tasks"]) {
      expect(names).not.toContain(reserved);
    }
  });

  it("merges run.tasks without dropping default tasks", () => {
    const config = defineConfig({
      run: {
        tasks: {
          build: "vp run -r build",
          verify: { command: [], dependsOn: ["check", "fallow", "test"] },
        },
      },
    });

    expect(config.run?.tasks).toEqual({
      check: "vp check",
      fallow: "fallow",
      repository: { command: "startingpoint-check-repository", cache: false },
      build: "vp run -r build",
      verify: { command: [], dependsOn: ["repository", "check", "fallow", "test"] },
    });
  });

  it("keeps check, fallow and repository in an overridden verify", () => {
    const objectConfig = defineConfig({
      run: { tasks: { verify: { command: [], dependsOn: ["test"] } } },
    });
    expect(objectConfig.run?.tasks?.["verify"]).toEqual({
      command: [],
      dependsOn: ["check", "fallow", "repository", "test"],
    });

    const commandConfig = defineConfig({ run: { tasks: { verify: "vp test" } } });
    expect(commandConfig.run?.tasks?.["verify"]).toEqual({
      command: "vp test",
      dependsOn: ["check", "fallow", "repository"],
    });
  });

  it("merges staged objects and supports staged functions", () => {
    const objectConfig = defineConfig({
      staged: { "*.rs": "cargo fmt --check" },
    });
    expect(objectConfig.staged).toEqual({
      "*": "vp check --fix",
      "*.rs": "cargo fmt --check",
    });

    const stagedFn = () => "vp check";
    const fnConfig = defineConfig({ staged: stagedFn });
    expect(fnConfig.staged).toBe(stagedFn);
  });

  it("merges fmt and lint options, rules, and deduplicates jsPlugins by name", () => {
    const config = defineConfig({
      fmt: { ignorePatterns: ["generated/**"] },
      lint: {
        plugins: ["unicorn"],
        ignorePatterns: ["generated/**"],
        options: { typeCheck: false },
        jsPlugins: [
          { name: "no-comments", specifier: "custom-no-comments" },
          { name: "extra", specifier: "eslint-plugin-extra" },
        ],
        rules: {
          "no-console": "error",
        },
      },
    });

    expect(config.fmt?.ignorePatterns).toEqual(["generated/**"]);
    expect(config.lint?.plugins).toEqual(["import", "typescript", "unicorn"]);
    expect(config.lint?.ignorePatterns).toEqual(["generated/**"]);
    expect(config.lint?.options).toEqual({ typeAware: true, typeCheck: false });
    expect(config.lint?.jsPlugins).toEqual([
      { name: "no-comments", specifier: "custom-no-comments" },
      { name: "startingpoint", specifier: "@startingpoint/config/lint" },
      { name: "extra", specifier: "eslint-plugin-extra" },
    ]);
    expect(config.lint?.rules?.["no-comments/disallowComments"]).toBeDefined();
    expect(config.lint?.rules?.["no-console"]).toBe("error");
  });

  it("preserves arbitrary top-level Vite+ config fields", () => {
    const config = defineConfig({
      defaultPackage: "apps/example",
    });

    expect(config.defaultPackage).toBe("apps/example");
  });

  it("adds the Vite+ plugins without wrapping in the defineConfig of vite-plus", () => {
    const names = (plugins: unknown[] | undefined): string[] =>
      (plugins ?? []).flatMap((plugin) =>
        typeof plugin === "object" && plugin !== null && "name" in plugin
          ? [String(plugin.name)]
          : [],
      );
    const userPlugin = { name: "user-plugin" };

    const config = defineConfig({ plugins: [userPlugin] });

    expect(names(config.plugins)).toEqual([
      "vite-plus:vitest-resolver",
      "vite-plus:auto-inline-matcher-deps",
      "vite-plus:coverage-version-guard",
      "vite-plus:vitest-cache-paths",
      "user-plugin",
    ]);
    expect(names(defineVitePlusConfig(config).plugins)).toEqual(names(config.plugins));
  });

  it("keeps philtz as a deprecated alias of defineConfig", () => {
    expect(philtz).toBe(defineConfig);
  });
});
