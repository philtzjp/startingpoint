import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { describe, expect, it } from "vite-plus/test";

import { expectedSpecifier, parseAddedLines } from "./lint.ts";

describe("expectedSpecifier", () => {
  const root = mkdtempSync(join(tmpdir(), "import-extension-"));
  mkdirSync(join(root, "lib"));
  writeFileSync(join(root, "lib", "a.ts"), "");
  writeFileSync(join(root, "lib", "index.ts"), "");
  writeFileSync(join(root, "b.js"), "");
  writeFileSync(join(root, "c.vue"), "");
  const importer = join(root, "main.ts");

  it("adds the TypeScript extension to relative imports", () => {
    expect(expectedSpecifier("./lib/a", importer)).toBe("./lib/a.ts");
    expect(expectedSpecifier("./lib/a.js", importer)).toBe("./lib/a.ts");
    expect(expectedSpecifier("./lib", importer)).toBe("./lib/index.ts");
    expect(expectedSpecifier("./c", importer)).toBe("./c.vue");
  });

  it("leaves packages, existing files and unknown targets alone", () => {
    expect(expectedSpecifier("hono", importer)).toBeUndefined();
    expect(expectedSpecifier("./lib/a.ts", importer)).toBeUndefined();
    expect(expectedSpecifier("./b.js", importer)).toBeUndefined();
    expect(expectedSpecifier("./missing", importer)).toBeUndefined();
  });
});

describe("parseAddedLines", () => {
  it("reads the added lines of each file from a diff with no context", () => {
    const diff = [
      "diff --git a/src/a.ts b/src/a.ts",
      "--- a/src/a.ts",
      "+++ b/src/a.ts",
      "@@ -1,0 +2,2 @@",
      "+const x = 1;",
      "+const y = 2;",
      "@@ -9 +11 @@",
      "-a",
      "+b",
      "diff --git a/src/b.ts b/src/b.ts",
      "--- a/src/b.ts",
      "+++ /dev/null",
      "@@ -1 +0,0 @@",
      "-gone",
    ].join("\n");

    const files = parseAddedLines(diff);
    expect([...files.keys()]).toEqual(["src/a.ts"]);
    expect([...(files.get("src/a.ts")?.lines ?? [])]).toEqual([2, 3, 11]);
  });
});
