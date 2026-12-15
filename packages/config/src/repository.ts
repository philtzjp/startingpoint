import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { checkRepository } from "./repository/check.ts";
import { countErrors, countWarnings, formatJson, formatReport } from "./repository/report.ts";
import type { Spec } from "./repository/spec.ts";
import type { Fetch } from "./repository/visibility.ts";

export type { Spec };

export function loadSpec(): Spec {
  return JSON.parse(
    readFileSync(new URL("../repository/spec.json", import.meta.url), "utf8"),
  ) as Spec;
}

export type Io = {
  cwd: string;
  env: Record<string, string | undefined>;
  now: Date;
  fetcher: Fetch;
  write: (text: string) => void;
};

export async function main(args: readonly string[], io: Io): Promise<number> {
  const all = args.includes("--all");
  const json = args.includes("--json");
  const strict = args.includes("--strict");
  const directory = args.find((arg) => !arg.startsWith("--")) ?? ".";
  const root = resolve(io.cwd, directory);
  const result = await checkRepository({
    root,
    spec: loadSpec(),
    env: io.env,
    today: io.now.toISOString().slice(0, 10),
    fetcher: io.fetcher,
  });
  io.write(json ? formatJson(result) : formatReport(result, all ? Number.POSITIVE_INFINITY : 10));
  const failing = countErrors(result) + (strict ? countWarnings(result) : 0);
  return failing > 0 ? 1 : 0;
}
