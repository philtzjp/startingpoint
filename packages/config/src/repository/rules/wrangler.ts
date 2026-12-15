import { addMonths } from "../dates.ts";
import { problem } from "../finding.ts";
import type { Check, Problem } from "../finding.ts";
import { matchesAny } from "../glob.ts";
import { isRecord, parseJsonc } from "../jsonc.ts";

function readConfig(text: string): Record<string, unknown> | undefined {
  const parsed = parseJsonc(text);
  return isRecord(parsed) ? parsed : undefined;
}

function configProblems(config: Record<string, unknown>, oldest: string): string[] {
  const messages: string[] = [];
  const observability = config["observability"];
  if (!isRecord(observability) || observability["enabled"] !== true) {
    messages.push("observability.enabled を true にしてください。");
  }
  if (config["workers_dev"] !== false) {
    messages.push("workers_dev を false にしてください。");
  }
  const date = config["compatibility_date"];
  if (typeof date !== "string" || date < oldest) {
    messages.push(`compatibility_date を ${oldest} 以降にしてください。`);
  }
  return messages;
}

const wranglerConfig: Check = ({ files, read, spec, today }) => {
  const names = new Set(spec.wrangler.files);
  const oldest = addMonths(today, -spec.wrangler.max_compatibility_age_months);
  return files
    .filter(
      (path) =>
        names.has(path.split("/").pop() ?? "") && !matchesAny(path, spec.file_names.ignored),
    )
    .flatMap((path): Problem[] => {
      const config = readConfig(read(path) ?? "");
      if (config === undefined) {
        return [problem("wrangler の設定を読めません。", path)];
      }
      if (config["main"] === undefined && config["assets"] === undefined) {
        return [];
      }
      return configProblems(config, oldest).map((message) => problem(message, path));
    });
};

export const wranglerChecks: Record<string, Check> = {
  "wrangler-config": wranglerConfig,
};
