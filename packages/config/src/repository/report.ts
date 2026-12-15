import type { Result } from "./check.ts";
import type { Finding } from "./finding.ts";

function line(finding: Finding): string {
  const where = finding.path === undefined ? "" : `${finding.path}: `;
  const level = finding.exempted === undefined ? finding.level : "exempt";
  const note = finding.exempted === undefined ? "" : ` (例外: ${finding.exempted})`;
  return `${level.padEnd(7)} ${finding.rule.padEnd(22)} ${where}${finding.message}${note}`;
}

function order(finding: Finding): number {
  if (finding.exempted !== undefined) {
    return 2;
  }
  return finding.level === "error" ? 0 : 1;
}

export function countErrors(result: Result): number {
  return result.findings.filter((f) => f.level === "error" && f.exempted === undefined).length;
}

export function countWarnings(result: Result): number {
  return result.findings.filter((f) => f.level === "warning" && f.exempted === undefined).length;
}

export function formatJson(result: Result): string {
  const { name, settings, findings } = result;
  const errors = countErrors(result);
  const warnings = countWarnings(result);
  const report = {
    name,
    category: settings.category,
    visibility: settings.visibility ?? null,
    counts: { error: errors, warning: warnings, exempt: findings.length - errors - warnings },
    findings,
    exemptions: settings.exemptions,
  };
  return `${JSON.stringify(report, null, 2)}\n`;
}

function limitPerRule(sorted: Finding[], limit: number): string[] {
  const shown = new Map<string, number>();
  const lines: string[] = [];
  for (const finding of sorted) {
    const key = `${finding.level}:${finding.rule}:${finding.exempted === undefined}`;
    const count = (shown.get(key) ?? 0) + 1;
    shown.set(key, count);
    if (count <= limit) {
      lines.push(line(finding));
    }
  }
  for (const [key, count] of shown) {
    if (count > limit) {
      lines.push(
        `        ${key.split(":")[1] ?? ""} はほかに ${count - limit} 件あります。--all で全部を表示します。`,
      );
    }
  }
  return lines;
}

export function formatReport(result: Result, limit = Number.POSITIVE_INFINITY): string {
  const { name, settings, findings } = result;
  const visibility = settings.visibility ?? "不明";
  const header = `${name} の構成の確認 (category: ${settings.category}, visibility: ${visibility})`;
  const sorted = [...findings].sort((a, b) => order(a) - order(b));
  const errors = countErrors(result);
  const warnings = countWarnings(result);
  const exempted = findings.length - errors - warnings;
  const summary = `error ${errors} 件、warning ${warnings} 件、例外 ${exempted} 件`;
  return [
    header,
    "",
    ...limitPerRule(sorted, limit),
    ...(sorted.length > 0 ? [""] : []),
    summary,
    "",
  ].join("\n");
}
