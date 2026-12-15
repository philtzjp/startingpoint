import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

import { describe, expect, it } from "vite-plus/test";

import { loadSpec } from "./repository.ts";
import { checks } from "./repository/check.ts";
import { globToRegExp } from "./repository/glob.ts";

const spec = loadSpec();

describe("spec", () => {
  it("has a check for every rule and a rule for every check", () => {
    const ids = spec.rules.map((rule) => rule.id);
    const special = ["repository-file", "visibility"];

    expect(new Set(ids).size).toBe(ids.length);
    expect([...ids].sort()).toEqual([...Object.keys(checks), ...special].sort());
  });

  it("uses only known categories and levels", () => {
    const categories = Object.keys(spec.categories);
    for (const rule of spec.rules) {
      expect(["error", "warning"]).toContain(rule.level);
      if (rule.categories !== "all") {
        expect(categories).toEqual(expect.arrayContaining(rule.categories));
      }
    }
  });

  it("keeps only pnpm's built-in names and the rules promoted in 0.3.1 as errors", () => {
    const errors = spec.rules.filter((rule) => rule.level === "error").map((rule) => rule.id);

    expect(errors.sort()).toEqual(
      [
        "actions-current",
        "ci-tests",
        "ci-workflow",
        "dependency-versions",
        "fallow-baseline",
        "reserved-script-names",
        "tsconfig-strictness",
        "wrangler-config",
      ].sort(),
    );
  });

  it("matches the hashes of the hooks in this repository", () => {
    for (const [path, hash] of Object.entries(spec.hooks.canonical)) {
      const text = readFileSync(new URL(`../../../${path}`, import.meta.url));
      expect(createHash("sha256").update(text).digest("hex"), path).toBe(hash);
    }
  });

  it("keeps the allowed script names apart from pnpm's built-in names", () => {
    const listed = [
      ...spec.scripts.root,
      ...spec.scripts.package,
      ...Object.values(spec.scripts.by_category).flatMap((extra) => [
        ...extra.root,
        ...extra.package,
      ]),
    ];

    expect(listed.filter((name) => spec.scripts.reserved.includes(name))).toEqual([]);
    expect(spec.scripts.root).not.toContain(spec.scripts.production);
  });
});

describe("globToRegExp", () => {
  it("matches single and nested path parts", () => {
    expect(globToRegExp("docs/*.md").test("docs/a.md")).toBe(true);
    expect(globToRegExp("docs/*.md").test("docs/a/b.md")).toBe(false);
    expect(globToRegExp(".github/**").test(".github/a/b.md")).toBe(true);
    expect(globToRegExp("**/dist/**").test("dist/a.js")).toBe(true);
    expect(globToRegExp("**/dist/**").test("apps/web/dist/a.js")).toBe(true);
    expect(globToRegExp("a?.ts").test("ab.ts")).toBe(true);
    expect(globToRegExp("a.ts").test("abts")).toBe(false);
  });
});
