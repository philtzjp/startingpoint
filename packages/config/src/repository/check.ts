import { readBase } from "./base.ts";
import {
  allManifests,
  fileReader,
  listFiles,
  repositoryName,
  workspacePackages,
} from "./context.ts";
import type { Context } from "./context.ts";
import { addDays, addMonths } from "./dates.ts";
import type { Check, Finding, Problem } from "./finding.ts";
import { matchesAny } from "./glob.ts";
import { configChecks } from "./rules/configs.ts";
import { documentChecks } from "./rules/documents.ts";
import { fallowChecks } from "./rules/fallow.ts";
import { fileNameChecks } from "./rules/file-names.ts";
import { hookChecks } from "./rules/hooks.ts";
import { packageChecks } from "./rules/packages.ts";
import { sentryChecks } from "./rules/sentry.ts";
import { typescriptChecks } from "./rules/typescript.ts";
import { versionChecks } from "./rules/versions.ts";
import { workflowChecks } from "./rules/workflows.ts";
import { wranglerChecks } from "./rules/wrangler.ts";
import { missingSettings, parseSettings, PERMANENT, SETTINGS_PATH } from "./settings.ts";
import type { Exemption, Settings } from "./settings.ts";
import type { Rule, Spec } from "./spec.ts";
import { fetchVisibility } from "./visibility.ts";
import type { Fetch } from "./visibility.ts";

export const checks: Record<string, Check> = {
  ...documentChecks,
  ...workflowChecks,
  ...hookChecks,
  ...packageChecks,
  ...configChecks,
  ...fileNameChecks,
  ...versionChecks,
  ...wranglerChecks,
  ...sentryChecks,
  ...typescriptChecks,
  ...fallowChecks,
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
      (exemption.paths.length === 0 || matchesAny(finding.path ?? "", exemption.paths)) &&
      (exemption.options.length === 0 || exemption.options.includes(finding.option ?? "")),
  );
}

function isExpired(exemption: Exemption, today: string): boolean {
  return exemption.expires !== PERMANENT && exemption.expires < today;
}

function applyExemptions(findings: Finding[], settings: Settings, today: string): Finding[] {
  return findings.map((finding) => {
    const exemption =
      finding.exemptable === false ? undefined : findExemption(finding, settings.exemptions);
    return exemption === undefined || isExpired(exemption, today)
      ? finding
      : { ...finding, exempted: exemption.reason };
  });
}

function expiryFindings(exemption: Exemption, spec: Spec, today: string): Finding[] {
  const rule = "repository-file";
  const path = SETTINGS_PATH;
  if (exemption.expires === PERMANENT) {
    return [];
  }
  if (exemption.expires < today) {
    const message = `${exemption.rule} の例外の期限 ${exemption.expires} が過ぎています。直すか、理由を見直して期限を延ばしてください。`;
    return [{ rule, level: "error", message, path }];
  }
  const max_months = spec.exemptions.kinds[exemption.kind]?.max_months ?? 0;
  const latest = addMonths(today, max_months);
  if (exemption.expires > latest) {
    const message = `${exemption.rule} の例外の期限 ${exemption.expires} は、kind ${exemption.kind} の上限の ${max_months} か月より先です。${latest} までにしてください。`;
    return [{ rule, level: "warning", message, path }];
  }
  if (exemption.expires <= addDays(today, spec.exemptions.warn_days)) {
    const message = `${exemption.rule} の例外の期限 ${exemption.expires} が近づいています。直すか、理由を見直して期限を延ばしてください。`;
    return [{ rule, level: "warning", message, path }];
  }
  return [];
}

function settingsFindings(settings: Settings, spec: Spec, today: string): Finding[] {
  const invalid = settings.problems.map((message): Finding => ({
    rule: "repository-file",
    level: "error",
    message,
    path: SETTINGS_PATH,
  }));
  const expiry = settings.exemptions.flatMap((exemption) => expiryFindings(exemption, spec, today));
  return [...invalid, ...expiry];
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
  const files = listFiles(root);
  const baseline_pattern = new RegExp(spec.fallow_baseline.files);
  const baseline_paths = files.filter(
    (path) => baseline_pattern.test(path) && !matchesAny(path, spec.file_names.ignored),
  );
  const context: Context = {
    root,
    spec,
    settings,
    name: repositoryName(root, env),
    files,
    packages: workspacePackages(root, reader.read),
    manifests: allManifests(files, spec.file_names.ignored, reader.read),
    base: await readBase(root, baseline_paths, env, fetcher),
    today,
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
    findings: [
      ...settingsFindings(settings, spec, today),
      ...applyExemptions(findings, settings, today),
    ],
  };
}
