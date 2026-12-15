import { execFileSync } from "node:child_process";
import { existsSync, statSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";

type Position = { line: number; column: number };

type Node = {
  type: string;
  loc?: { start: Position; end: Position };
  parent?: Node;
  [key: string]: unknown;
};

type Literal = Node & { type: "Literal"; value: unknown };

type Fixer = { replaceText: (node: Node, text: string) => unknown };

type Report = { node: Node; message: string; fix?: (fixer: Fixer) => unknown };

type RuleContext = {
  filename: string;
  report: (report: Report) => void;
};

type Rule = {
  meta: { type: "problem" | "suggestion"; fixable?: "code"; docs?: { description: string } };
  create: (context: RuleContext) => Record<string, (node: Node) => void>;
};

const JAVASCRIPT_EXTENSIONS: Record<string, string[]> = {
  ".js": [".ts", ".tsx"],
  ".jsx": [".tsx"],
  ".mjs": [".mts"],
  ".cjs": [".cts"],
};
const RESOLVED_EXTENSIONS = [".ts", ".tsx", ".vue", "/index.ts", "/index.tsx"];

function isFile(path: string): boolean {
  return existsSync(path) && statSync(path).isFile();
}

export function expectedSpecifier(specifier: string, importer: string): string | undefined {
  if (!specifier.startsWith("./") && !specifier.startsWith("../")) {
    return undefined;
  }
  const directory = dirname(importer);
  const extension = /\.[a-z]+$/.exec(specifier)?.[0] ?? "";
  const replacements = JAVASCRIPT_EXTENSIONS[extension];
  if (replacements !== undefined) {
    if (isFile(resolve(directory, specifier))) {
      return undefined;
    }
    const stem = specifier.slice(0, -extension.length);
    const found = replacements.find((candidate) => isFile(resolve(directory, stem + candidate)));
    return found === undefined ? undefined : stem + found;
  }
  if (isFile(resolve(directory, specifier))) {
    return undefined;
  }
  const found = RESOLVED_EXTENSIONS.find((candidate) =>
    isFile(resolve(directory, specifier + candidate)),
  );
  return found === undefined ? undefined : specifier + found;
}

function sourceOf(node: Node): Literal | undefined {
  const source = node["source"] as Node | null | undefined;
  return source?.type === "Literal" ? (source as Literal) : undefined;
}

const importExtension: Rule = {
  meta: {
    type: "problem",
    fixable: "code",
    docs: { description: "相対の import に、読み込むファイルの拡張子を書く" },
  },
  create(context) {
    const check = (node: Node): void => {
      const source = sourceOf(node);
      if (source === undefined || typeof source.value !== "string") {
        return;
      }
      const expected = expectedSpecifier(source.value, context.filename);
      if (expected === undefined) {
        return;
      }
      context.report({
        node: source,
        message: `"${source.value}" を "${expected}" にしてください。`,
        fix: (fixer) => fixer.replaceText(source, JSON.stringify(expected)),
      });
    };
    return {
      ImportDeclaration: check,
      ExportNamedDeclaration: check,
      ExportAllDeclaration: check,
      ImportExpression: check,
    };
  },
};

export type AddedLines = { all: boolean; lines: Set<number> };

type Changes = { root: string; base: string; files: Map<string, AddedLines> };

function git(root: string, args: string[]): string | undefined {
  try {
    return execFileSync("git", args, {
      cwd: root,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      maxBuffer: 256 * 1024 * 1024,
    });
  } catch {
    return undefined;
  }
}

export function parseAddedLines(diff: string): Map<string, AddedLines> {
  const files = new Map<string, AddedLines>();
  let current: AddedLines | undefined;
  for (const line of diff.split("\n")) {
    const file = /^\+\+\+ b\/(.+)$/.exec(line);
    if (file?.[1] !== undefined) {
      current = files.get(file[1]) ?? { all: false, lines: new Set<number>() };
      files.set(file[1], current);
      continue;
    }
    if (line.startsWith("+++ /dev/null")) {
      current = undefined;
      continue;
    }
    const hunk = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/.exec(line);
    if (hunk !== null && current !== undefined) {
      const start = Number(hunk[1]);
      const count = hunk[2] === undefined ? 1 : Number(hunk[2]);
      for (let offset = 0; offset < count; offset += 1) {
        current.lines.add(start + offset);
      }
    }
  }
  return files;
}

function verified(root: string, ref: string): string | undefined {
  return git(root, ["rev-parse", "--verify", "--quiet", ref]) === undefined ? undefined : ref;
}

function baseRef(root: string): string {
  const branch = process.env["GITHUB_BASE_REF"];
  const candidates = [
    ...(branch === undefined || branch === "" ? [] : [`origin/${branch}`]),
    "origin/HEAD",
    "origin/main",
  ];
  for (const candidate of candidates) {
    const ref = verified(root, candidate);
    if (ref !== undefined) {
      return ref;
    }
  }
  return "HEAD";
}

function collectChanges(root: string): Changes {
  const base = baseRef(root);
  const diff = git(root, ["diff", "--no-color", "--no-ext-diff", "-U0", base]) ?? "";
  const files = parseAddedLines(diff);
  const untracked = git(root, ["ls-files", "--others", "--exclude-standard"]) ?? "";
  const added = git(root, ["diff", "--name-only", "--diff-filter=A", base]) ?? "";
  for (const path of [...untracked.split("\n"), ...added.split("\n")].filter((p) => p !== "")) {
    files.set(path, { all: true, lines: new Set<number>() });
  }
  return { root, base, files };
}

const changes_by_root = new Map<string, Changes | undefined>();

function changesFor(filename: string): { changes: Changes; path: string } | undefined {
  const directory = dirname(filename);
  const root = git(directory, ["rev-parse", "--show-toplevel"])?.trim();
  if (root === undefined || root === "") {
    return undefined;
  }
  if (!changes_by_root.has(root)) {
    changes_by_root.set(
      root,
      git(root, ["rev-parse", "--verify", "--quiet", "HEAD"]) === undefined
        ? undefined
        : collectChanges(root),
    );
  }
  const changes = changes_by_root.get(root);
  return changes === undefined ? undefined : { changes, path: relative(root, filename) };
}

const CAMEL_CASE = /[a-z0-9][A-Z]/;
const FUNCTIONS = new Set(["ArrowFunctionExpression", "FunctionExpression", "ClassExpression"]);

function isExported(node: Node): boolean {
  let current = node.parent;
  while (current !== undefined) {
    if (current.type === "ExportNamedDeclaration") {
      return true;
    }
    if (current.type !== "VariableDeclaration") {
      return false;
    }
    current = current.parent;
  }
  return false;
}

function camelCaseLocal(node: Node): (Node & { name: string }) | undefined {
  const id = node["id"] as Node & { name?: unknown };
  const init = node["init"] as Node | null | undefined;
  if (id.type !== "Identifier" || typeof id.name !== "string" || !CAMEL_CASE.test(id.name)) {
    return undefined;
  }
  if (FUNCTIONS.has(init?.type ?? "") || isExported(node)) {
    return undefined;
  }
  return id as Node & { name: string };
}

const snakeCaseLocals: Rule = {
  meta: {
    type: "suggestion",
    docs: { description: "新しく書いた行のローカル変数の名前を snake_case にする" },
  },
  create(context) {
    const found = changesFor(context.filename);
    const added = found?.changes.files.get(found.path);
    if (found === undefined || added === undefined) {
      return {};
    }
    let previous: string | undefined;
    const existedBefore = (name: string): boolean => {
      previous ??= git(found.changes.root, ["show", `${found.changes.base}:${found.path}`]) ?? "";
      return new RegExp(`\\b${name}\\b`).test(previous);
    };
    return {
      VariableDeclarator(node) {
        const id = camelCaseLocal(node);
        if (id === undefined || !(added.all || added.lines.has(id.loc?.start.line ?? 0))) {
          return;
        }
        if (!added.all && existedBefore(id.name)) {
          return;
        }
        const snake = id.name.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLowerCase();
        context.report({
          node: id,
          message: `ローカル変数 ${id.name} は ${snake} のように snake_case にしてください。`,
        });
      },
    };
  },
};

export default {
  meta: { name: "startingpoint" },
  rules: {
    "import-extension": importExtension,
    "snake-case-locals": snakeCaseLocals,
  },
};
