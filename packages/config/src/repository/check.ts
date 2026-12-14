import {
  type Context,
  fileReader,
  listFiles,
  repositoryName,
  workspacePackages,
} from "./context.ts";
import type { Check, Finding, Problem } from "./finding.ts";
import { matchesAny } from "./glob.ts";
import { configChecks } from "./rules/configs.ts";
import { documentChecks } from "./rules/documents.ts";
import { fileNameChecks } from "./rules/file-names.ts";
import { hookChecks } from "./rules/hooks.ts";
import { packageChecks } from "./rules/packages.ts";
import { workflowChecks } from "./rules/workflows.ts";
import {
  type Exemption,
  missingSettings,
  parseSettings,
  SETTINGS_PATH,
  type Settings,
} from "./settings.ts";
import type { Rule, Spec } from "./spec.ts";
import { type Fetch, fetchVisibility } from "./visibility.ts";

export const checks: Record<string, Check> = {
  ...documentChecks,
  ...workflowChecks,
  ...hookChecks,
  ...packageChecks,
  ...configChecks,
  ...fileNameChecks,
};

export type Options = {
  root: string;
  spec: Spec;
  env: Record<string, string | undefined>;
  today: string;
  fetcher: Fetch;
};

export type Result = {
  name: string;
  settings: Settings;
  findings: Finding[];
};

function appliesTo(rule: Rule, context: Context): boolean {
  if (rule.requires === "package-json" && !context.exists("package.json")) {
    return false;
  }
  return rule.categories === "all" || rule.categories.includes(context.settings.category);
}

function findExemption(finding: Finding, exemptions: Exemption[]): Exemption | undefined {
  return exemptions.find(
    (exemption) =>
      exemption.rule === finding.rule &&
      (exemption.paths.length === 0 || matchesAny(finding.path ?? "", exemption.paths)),
  );
}

function applyExemptions(findings: Finding[], settings: Settings, today: string): Finding[] {
  return findings.map((finding) => {
    const exemption = findExemption(finding, settings.exemptions);
    return exemption === undefined || exemption.expires < today
      ? finding
      : { ...finding, exempted: exemption.reason };
  });
}

function settingsFindings(settings: Settings, today: string): Finding[] {
  const rule = "repository-file";
  const invalid = settings.problems.map((message): Finding => ({
    rule,
    level: "error",
    message,
    path: SETTINGS_PATH,
  }));
  const expired = settings.exemptions
    .filter((exemption) => exemption.expires < today)
    .map((exemption): Finding => ({
      rule,
      level: "error",
      message: `${exemption.rule} の例外の期限 ${exemption.expires} が過ぎています。直すか、理由を見直して期限を延ばしてください。`,
      path: SETTINGS_PATH,
    }));
  return [...invalid, ...expired];
}

function missingFile(settings: Settings): Problem[] {
  return settings.found
    ? []
    : [{ message: `${SETTINGS_PATH} がありません。category と visibility を書いてください。` }];
}

function visibilityProblems(settings: Settings, actual: string | undefined): Problem[] {
  if (actual === undefined || settings.visibility === undefined || actual === settings.visibility) {
    return [];
  }
  return [
    {
      message: `visibility が ${settings.visibility} ですが、GitHub では ${actual} です。`,
      path: SETTINGS_PATH,
    },
  ];
}

function readSettings(root: string, spec: Spec): Settings {
  const { read, exists } = fileReader(root);
  const source = read(SETTINGS_PATH);
  return source === undefined
    ? missingSettings(exists("package.json"))
    : parseSettings(source, spec);
}

function runRule(rule: Rule, context: Context, special: Record<string, Problem[]>): Finding[] {
  const problems = special[rule.id] ?? checks[rule.id]?.(context) ?? [];
  return problems.map((p) => ({ ...p, rule: rule.id, level: rule.level }));
}

export async function checkRepository(options: Options): Promise<Result> {
  const { root, spec, env, today, fetcher } = options;
  const loaded = readSettings(root, spec);
  const actual = await fetchVisibility(env, fetcher);
  const settings =
    loaded.visibility === undefined && actual !== undefined
      ? { ...loaded, visibility: actual }
      : loaded;
  const reader = fileReader(root);
  const context: Context = {
    root,
    spec,
    settings,
    name: repositoryName(root, env),
    files: listFiles(root),
    packages: workspacePackages(root, reader.read),
    ...reader,
  };
  const special = {
    "repository-file": missingFile(settings),
    visibility: visibilityProblems(loaded, actual),
  };
  const findings = spec.rules
    .filter((rule) => appliesTo(rule, context))
    .flatMap((rule) => runRule(rule, context, special));
  return {
    name: context.name,
    settings,
    findings: [...settingsFindings(settings, today), ...applyExemptions(findings, settings, today)],
  };
}
