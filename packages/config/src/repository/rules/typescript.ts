import { problem } from "../finding.ts";
import type { Check, Problem } from "../finding.ts";
import { matchesAny } from "../glob.ts";
import { isRecord, parseJsonc } from "../jsonc.ts";

const tsconfigStrictness: Check = ({ files, read, spec }) => {
  const pattern = new RegExp(spec.tsconfig_strictness.files);
  const expected = spec.tsconfig_strictness.options;
  return files
    .filter((path) => pattern.test(path) && !matchesAny(path, spec.file_names.ignored))
    .flatMap((path): Problem[] => {
      const parsed = parseJsonc(read(path) ?? "");
      const options = isRecord(parsed) ? parsed["compilerOptions"] : undefined;
      if (!isRecord(options)) {
        return [];
      }
      return Object.entries(expected)
        .filter(([option, value]) => option in options && options[option] !== value)
        .map(([option, value]) => ({
          ...problem(
            `${option} を ${String(value)} から変えています。戻すか、.github/repository.yml の例外の options に書いてください。`,
            path,
          ),
          option,
        }));
    });
};

export const typescriptChecks: Record<string, Check> = {
  "tsconfig-strictness": tsconfigStrictness,
};
