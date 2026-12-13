import { describe, expect, it } from "vite-plus/test";

import { philtz } from "./index.ts";

describe("philtz", () => {
  it("returns default Vite+ configuration when called without overrides", () => {
    const config = philtz();

    expect(config.staged).toEqual({ "*": "vp check --fix" });
    expect(config.run?.tasks).toEqual({
      check: "vp check",
      fallow: "fallow",
      verify: { command: [], dependsOn: ["check", "fallow"] },
    });
    expect(config.fmt).toEqual({
      sortImports: true,
      sortPackageJson: true,
    });
    expect(config.lint?.options).toEqual({ typeAware: true, typeCheck: true });
    expect(config.lint?.jsPlugins).toEqual([
      { name: "no-comments", specifier: "eslint-plugin-no-comments" },
    ]);
    expect(config.lint?.rules?.["no-comments/disallowComments"]).toBeDefined();
  });

  it("does not define default tasks named after pnpm built-in commands", () => {
    const names = Object.keys(philtz().run?.tasks ?? {});

    for (const reserved of ["deploy", "clean", "setup", "rebuild", "tasks"]) {
      expect(names).not.toContain(reserved);
    }
  });

  it("merges run.tasks without dropping default tasks", () => {
    const config = philtz({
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
      build: "vp run -r build",
      verify: { command: [], dependsOn: ["check", "fallow", "test"] },
    });
  });

  it("merges staged objects and supports staged functions", () => {
    const objectConfig = philtz({
      staged: { "*.rs": "cargo fmt --check" },
    });
    expect(objectConfig.staged).toEqual({
      "*": "vp check --fix",
      "*.rs": "cargo fmt --check",
    });

    const stagedFn = () => "vp check";
    const fnConfig = philtz({ staged: stagedFn });
    expect(fnConfig.staged).toBe(stagedFn);
  });

  it("merges fmt and lint options, rules, and deduplicates jsPlugins by name", () => {
    const config = philtz({
      fmt: { semi: false },
      lint: {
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

    expect(config.fmt).toEqual({
      sortImports: true,
      sortPackageJson: true,
      semi: false,
    });
    expect(config.lint?.ignorePatterns).toEqual(["generated/**"]);
    expect(config.lint?.options).toEqual({ typeAware: true, typeCheck: false });
    expect(config.lint?.jsPlugins).toEqual([
      { name: "no-comments", specifier: "custom-no-comments" },
      { name: "extra", specifier: "eslint-plugin-extra" },
    ]);
    expect(config.lint?.rules?.["no-comments/disallowComments"]).toBeDefined();
    expect(config.lint?.rules?.["no-console"]).toBe("error");
  });

  it("preserves arbitrary top-level Vite+ config fields", () => {
    const config = philtz({
      defaultPackage: "apps/example",
    });

    expect(config.defaultPackage).toBe("apps/example");
  });
});
