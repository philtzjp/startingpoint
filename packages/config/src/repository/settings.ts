import { parse } from "yaml";

import type { Spec } from "./spec.ts";

export const SETTINGS_PATH = ".github/repository.yml";

export type Visibility = "public" | "private";

export type Exemption = {
  rule: string;
  reason: string;
  expires: string;
  paths: string[];
};

export type AllowedScript = {
  name: string;
  reason: string;
};

export type Settings = {
  found: boolean;
  category: string;
  visibility: Visibility | undefined;
  scripts: AllowedScript[];
  exemptions: Exemption[];
  problems: string[];
};

const KNOWN_KEYS = new Set(["category", "visibility", "scripts", "exemptions"]);
const DATE = /^\d{4}-\d{2}-\d{2}$/;

type Raw = Record<string, unknown>;

function isRecord(value: unknown): value is Raw {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function text(value: unknown): string | undefined {
  if (typeof value === "string" && value.trim() !== "") {
    return value.trim();
  }
  return undefined;
}

function date(value: unknown): string | undefined {
  if (value instanceof Date) {
    return value.toISOString().slice(0, 10);
  }
  const written = text(value);
  return written !== undefined && DATE.test(written) ? written : undefined;
}

function list(raw: Raw, key: string, problems: string[]): unknown[] {
  const value = raw[key];
  if (value === undefined || value === null) {
    return [];
  }
  if (!Array.isArray(value)) {
    problems.push(`${key} は配列で書いてください。`);
    return [];
  }
  return value;
}

function readScript(entry: unknown, index: number, problems: string[]): AllowedScript[] {
  const name = isRecord(entry) ? text(entry["name"]) : undefined;
  const reason = isRecord(entry) ? text(entry["reason"]) : undefined;
  if (name === undefined || reason === undefined) {
    problems.push(`scripts[${index}] には name と reason を書いてください。`);
    return [];
  }
  return [{ name, reason }];
}

function readPaths(entry: Raw, index: number, problems: string[]): string[] {
  const paths = entry["paths"];
  if (paths === undefined) {
    return [];
  }
  if (Array.isArray(paths) && paths.every((p) => typeof p === "string")) {
    return paths;
  }
  problems.push(`exemptions[${index}].paths は文字列の配列で書いてください。`);
  return [];
}

function readExemption(entry: unknown, index: number, spec: Spec, problems: string[]): Exemption[] {
  if (!isRecord(entry)) {
    problems.push(`exemptions[${index}] には rule、reason、expires を書いてください。`);
    return [];
  }
  const rule = text(entry["rule"]);
  const reason = text(entry["reason"]);
  const expires = date(entry["expires"]);
  if (rule === undefined || reason === undefined || expires === undefined) {
    problems.push(
      `exemptions[${index}] には rule、reason、expires を書いてください。expires は YYYY-MM-DD です。`,
    );
    return [];
  }
  if (!spec.rules.some((r) => r.id === rule)) {
    problems.push(`exemptions[${index}] の rule "${rule}" は決まりにありません。`);
    return [];
  }
  return [{ rule, reason, expires, paths: readPaths(entry, index, problems) }];
}

function readCategory(raw: Raw, spec: Spec, problems: string[]): string {
  const category = text(raw["category"]);
  if (category === undefined || !(category in spec.categories)) {
    const names = Object.keys(spec.categories).join(", ");
    problems.push(`category は ${names} のどれかにしてください。`);
    return "typescript";
  }
  return category;
}

function readVisibility(raw: Raw, problems: string[]): Visibility | undefined {
  const visibility = raw["visibility"];
  if (visibility === "public" || visibility === "private") {
    return visibility;
  }
  problems.push("visibility は public か private にしてください。");
  return undefined;
}

function parseDocument(source: string, problems: string[]): Raw | undefined {
  try {
    const parsed: unknown = parse(source);
    if (isRecord(parsed)) {
      return parsed;
    }
  } catch (error) {
    problems.push(`YAML として読めません: ${(error as Error).message}`);
    return undefined;
  }
  problems.push("YAML の一番上は、キーと値の組にしてください。");
  return undefined;
}

export function missingSettings(hasPackageJson: boolean): Settings {
  return {
    found: false,
    category: hasPackageJson ? "typescript" : "meta",
    visibility: undefined,
    scripts: [],
    exemptions: [],
    problems: [],
  };
}

export function parseSettings(source: string, spec: Spec): Settings {
  const problems: string[] = [];
  const raw = parseDocument(source, problems) ?? {};
  for (const key of Object.keys(raw)) {
    if (!KNOWN_KEYS.has(key)) {
      problems.push(`${key} は書けないキーです。`);
    }
  }
  return {
    found: true,
    category: readCategory(raw, spec, problems),
    visibility: readVisibility(raw, problems),
    scripts: list(raw, "scripts", problems).flatMap((entry, i) => readScript(entry, i, problems)),
    exemptions: list(raw, "exemptions", problems).flatMap((entry, i) =>
      readExemption(entry, i, spec, problems),
    ),
    problems,
  };
}
