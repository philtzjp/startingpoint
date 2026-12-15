import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { basename, join } from "node:path";

import { parse } from "yaml";

import { matchesAny } from "./glob.ts";
import type { Settings } from "./settings.ts";
import type { Spec } from "./spec.ts";

export type PackageJson = {
  name?: string;
  packageManager?: string;
  devEngines?: { packageManager?: { name?: string; version?: string } };
  engines?: { node?: string };
  scripts?: Record<string, string>;
  [field: string]: unknown;
};

export type WorkspacePackage = {
  path: string;
  manifest: PackageJson;
  root: boolean;
};

export type Context = {
  root: string;
  spec: Spec;
  settings: Settings;
  name: string;
  files: string[];
  packages: WorkspacePackage[];
  manifests: WorkspacePackage[];
  base: Map<string, string>;
  today: string;
  read: (path: string) => string | undefined;
  exists: (path: string) => boolean;
};

const SKIPPED_DIRECTORIES = new Set([".git", "node_modules"]);

function walk(root: string, directory: string, found: string[]): void {
  for (const entry of readdirSync(join(root, directory), { withFileTypes: true })) {
    if (SKIPPED_DIRECTORIES.has(entry.name)) {
      continue;
    }
    const path = directory === "" ? entry.name : `${directory}/${entry.name}`;
    if (entry.isDirectory()) {
      walk(root, path, found);
    } else {
      found.push(path);
    }
  }
}

export function listFiles(root: string): string[] {
  try {
    const output = execFileSync(
      "git",
      ["ls-files", "-z", "--cached", "--others", "--exclude-standard"],
      { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] },
    );
    return output
      .split("\0")
      .filter((path) => path !== "" && existsSync(join(root, path)))
      .sort();
  } catch {
    const found: string[] = [];
    walk(root, "", found);
    return found.sort();
  }
}

function nameFromRemote(root: string): string | undefined {
  try {
    const url = execFileSync("git", ["remote", "get-url", "origin"], {
      cwd: root,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
    return /([^/:]+?)(?:\.git)?$/.exec(url)?.[1];
  } catch {
    return undefined;
  }
}

export function repositoryName(root: string, env: Record<string, string | undefined>): string {
  const fromActions = env["GITHUB_REPOSITORY"]?.split("/")[1];
  return fromActions ?? nameFromRemote(root) ?? basename(root);
}

function workspacePatterns(read: Context["read"]): string[] {
  const text = read("pnpm-workspace.yaml");
  if (text === undefined) {
    return [];
  }
  const parsed = parse(text) as { packages?: unknown } | null;
  const patterns = parsed?.packages;
  return Array.isArray(patterns) ? patterns.filter((p): p is string => typeof p === "string") : [];
}

function expandPattern(root: string, pattern: string): string[] {
  if (pattern.startsWith("!")) {
    return [];
  }
  if (!pattern.endsWith("/*")) {
    return [pattern];
  }
  const parent = pattern.slice(0, -2);
  const directory = join(root, parent);
  if (!existsSync(directory) || !statSync(directory).isDirectory()) {
    return [];
  }
  return readdirSync(directory, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => `${parent}/${entry.name}`);
}

function readManifest(read: Context["read"], path: string): PackageJson | undefined {
  const text = read(path);
  if (text === undefined) {
    return undefined;
  }
  try {
    return JSON.parse(text) as PackageJson;
  } catch {
    return undefined;
  }
}

export function workspacePackages(root: string, read: Context["read"]): WorkspacePackage[] {
  const rootManifest = readManifest(read, "package.json");
  if (rootManifest === undefined) {
    return [];
  }
  const packages: WorkspacePackage[] = [
    { path: "package.json", manifest: rootManifest, root: true },
  ];
  const directories = new Set(workspacePatterns(read).flatMap((p) => expandPattern(root, p)));
  for (const directory of [...directories].sort()) {
    const path = `${directory}/package.json`;
    const manifest = readManifest(read, path);
    if (manifest !== undefined) {
      packages.push({ path, manifest, root: false });
    }
  }
  return packages;
}

export function allManifests(
  files: string[],
  ignored: string[],
  read: Context["read"],
): WorkspacePackage[] {
  return files
    .filter(
      (path) =>
        (path === "package.json" || path.endsWith("/package.json")) && !matchesAny(path, ignored),
    )
    .flatMap((path) => {
      const manifest = readManifest(read, path);
      return manifest === undefined ? [] : [{ path, manifest, root: path === "package.json" }];
    });
}

export function fileReader(root: string): Pick<Context, "read" | "exists"> {
  return {
    read: (path) => {
      try {
        return readFileSync(join(root, path), "utf8");
      } catch {
        return undefined;
      }
    },
    exists: (path) => existsSync(join(root, path)),
  };
}
