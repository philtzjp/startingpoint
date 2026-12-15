import type { Context } from "../context.ts";
import { problem } from "../finding.ts";
import type { Check, Problem } from "../finding.ts";
import { matchesAny } from "../glob.ts";
import { isRecord, parseJsonc } from "../jsonc.ts";

function countEntries(value: unknown): number {
  if (Array.isArray(value)) {
    return value.length;
  }
  if (typeof value === "number") {
    return value;
  }
  if (isRecord(value)) {
    return Object.values(value).reduce<number>((sum, item) => sum + countEntries(item), 0);
  }
  return 0;
}

export function countBaseline(text: string, ignored_keys: string[]): number | undefined {
  const parsed = parseJsonc(text);
  if (!isRecord(parsed) || !("scope_reasons" in parsed)) {
    return undefined;
  }
  return Object.entries(parsed)
    .filter(([key]) => !ignored_keys.includes(key))
    .reduce((sum, [, value]) => sum + countEntries(value), 0);
}

function baselinePaths(context: Context): string[] {
  const pattern = new RegExp(context.spec.fallow_baseline.files);
  return context.files.filter(
    (path) => pattern.test(path) && !matchesAny(path, context.spec.file_names.ignored),
  );
}

const fallowBaseline: Check = (context) => {
  const { ignored_keys } = context.spec.fallow_baseline;
  return baselinePaths(context).flatMap((path): Problem[] => {
    const count = countBaseline(context.read(path) ?? "", ignored_keys);
    if (count === undefined) {
      return [];
    }
    const problems = [
      problem(
        `fallow の baseline に ${count} 件あります。直すか、.github/repository.yml の例外に書いてください。`,
        path,
      ),
    ];
    const base_text = context.base.get(path);
    const base_count = base_text === undefined ? undefined : countBaseline(base_text, ignored_keys);
    if (base_count !== undefined && count > base_count) {
      problems.push({
        ...problem(
          `fallow の baseline が main の ${base_count} 件から ${count} 件に増えています。増やさずに直してください。`,
          path,
        ),
        exemptable: false,
      });
    }
    return problems;
  });
};

export const fallowChecks: Record<string, Check> = {
  "fallow-baseline": fallowBaseline,
};
