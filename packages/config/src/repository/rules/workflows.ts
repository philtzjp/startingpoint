import { parse } from "yaml";

import type { Context } from "../context.ts";
import { problem } from "../finding.ts";
import type { Check, Problem } from "../finding.ts";

type Job = {
  if?: unknown;
  needs?: unknown;
  environment?: unknown;
  "runs-on"?: unknown;
  "timeout-minutes"?: unknown;
  uses?: unknown;
  with?: unknown;
};

type Workflow = {
  path: string;
  text: string;
  triggers: string[];
  name: string;
  on: unknown;
  concurrency: unknown;
  jobs: Record<string, Job>;
};

const WORKFLOW = /^\.github\/workflows\/[^/]+\.ya?ml$/;
const ACTION = /^\.github\/actions\/.+\/action\.ya?ml$/;
const USES = /^\s*(?:-\s+)?uses:\s*["']?([^"'\s#]+)["']?\s*(?:#\s*(\S.*))?$/;
const SHA = /^[0-9a-f]{40}$/;
const VERSION_COMMENT = /^v?\d/;
const REUSABLE = /^([^/]+\/[^/]+)\/\.github\/workflows\/[^@]+@(.+)$/;
const LINE_CONTINUATION = /\\\n\s*/g;
const DRY_RUN = /\s--dry-run\b/;

function triggersOf(on: unknown): string[] {
  if (typeof on === "string") {
    return [on];
  }
  if (Array.isArray(on)) {
    return on.filter((t): t is string => typeof t === "string");
  }
  if (typeof on === "object" && on !== null) {
    return Object.keys(on);
  }
  return [];
}

type RawWorkflow = { on?: unknown; name?: unknown; concurrency?: unknown; jobs?: unknown };

function parseWorkflow(text: string): RawWorkflow {
  try {
    const parsed = parse(text) as RawWorkflow | null;
    return parsed ?? {};
  } catch {
    return {};
  }
}

function readWorkflow({ read }: Context, path: string): Workflow | undefined {
  const text = read(path);
  if (text === undefined) {
    return undefined;
  }
  const parsed = parseWorkflow(text);
  const jobs =
    typeof parsed.jobs === "object" && parsed.jobs !== null
      ? (parsed.jobs as Record<string, Job>)
      : {};
  return {
    path,
    text,
    triggers: triggersOf(parsed.on),
    name: typeof parsed.name === "string" ? parsed.name : "",
    on: parsed.on,
    concurrency: parsed.concurrency,
    jobs,
  };
}

function workflows(context: Context): Workflow[] {
  return context.files
    .filter((path) => WORKFLOW.test(path))
    .flatMap((path) => readWorkflow(context, path) ?? []);
}

export function usesLines(context: Context): { path: string; target: string; comment: string }[] {
  const paths = context.files.filter((path) => WORKFLOW.test(path) || ACTION.test(path));
  return paths.flatMap((path) =>
    (context.read(path) ?? "").split("\n").flatMap((line) => {
      const match = USES.exec(line);
      return match?.[1] === undefined ? [] : [{ path, target: match[1], comment: match[2] ?? "" }];
    }),
  );
}

const pullRequestCi: Check = (context) => {
  const found = workflows(context).some((w) => w.triggers.includes("pull_request"));
  return found ? [] : [problem("pull_request で動く CI のワークフローがありません。")];
};

function pinProblem(target: string, comment: string): string | undefined {
  const [action, ref = ""] = target.split("@");
  if (!SHA.test(ref)) {
    return `${target} をコミット SHA で固定してください。`;
  }
  if (!action?.startsWith("philtzjp/") && !VERSION_COMMENT.test(comment)) {
    return `${target} の後ろに「# v1.2.3」の形で版のコメントを付けてください。`;
  }
  return undefined;
}

const actionsPinned: Check = (context) =>
  usesLines(context)
    .filter(({ target }) => !target.startsWith("./") && !target.startsWith("docker://"))
    .flatMap(({ path, target, comment }) => {
      const message = pinProblem(target, comment);
      return message === undefined ? [] : [problem(message, path)];
    });

function runsReleaseCommand(text: string, command_pattern: string): boolean {
  const commands = new RegExp(command_pattern);
  return text
    .replace(LINE_CONTINUATION, " ")
    .split("\n")
    .some((line) => commands.test(line) && !DRY_RUN.test(line));
}

function isRelease(workflow: Workflow, context: Context): boolean {
  const { name_pattern, command_pattern } = context.spec.release_workflows;
  const names = new RegExp(name_pattern, "i");
  const fileName = workflow.path.split("/").pop() ?? "";
  return (
    names.test(fileName) ||
    names.test(workflow.name) ||
    runsReleaseCommand(workflow.text, command_pattern)
  );
}

function triggerProblems(workflow: Workflow, context: Context): Problem[] {
  const allowed = new Set(context.spec.release_workflows.allowed_triggers);
  const extra = workflow.triggers.filter((trigger) => !allowed.has(trigger));
  if (extra.length === 0) {
    return [];
  }
  const message = `デプロイやリリースのワークフローは workflow_dispatch だけで起動します。${extra.join(", ")} を外してください。`;
  return [problem(message, workflow.path)];
}

function needsOf(job: Job): string[] {
  if (typeof job.needs === "string") {
    return [job.needs];
  }
  return Array.isArray(job.needs)
    ? job.needs.filter((n): n is string => typeof n === "string")
    : [];
}

function withInputs(job: Job): Record<string, unknown> {
  return typeof job.with === "object" && job.with !== null
    ? (job.with as Record<string, unknown>)
    : {};
}

function guardedJobs(workflow: Workflow, guard: RegExp): Set<string> {
  const guarded = new Set<string>();
  let changed = true;
  while (changed) {
    changed = false;
    for (const [id, job] of Object.entries(workflow.jobs)) {
      if (guarded.has(id)) {
        continue;
      }
      const by_if = typeof job.if === "string" && guard.test(job.if);
      const by_environment =
        job.environment !== undefined || withInputs(job)["environment"] !== undefined;
      const by_needs = needsOf(job).some((need) => guarded.has(need));
      if (by_if || by_environment || by_needs) {
        guarded.add(id);
        changed = true;
      }
    }
  }
  return guarded;
}

function jobProblems(workflow: Workflow, context: Context): Problem[] {
  const guard = new RegExp(context.spec.release_workflows.main_guard_pattern);
  const guarded = guardedJobs(workflow, guard);
  return Object.entries(workflow.jobs).flatMap(([id, job]): Problem[] => {
    const problems: Problem[] = [];
    if (!guarded.has(id)) {
      problems.push(
        problem(
          `ジョブ ${id} に if: github.ref == 'refs/heads/main' を付けるか、deployment_branches を main にした Environment を使ってください。`,
          workflow.path,
        ),
      );
    }
    if (job.uses === undefined && job["timeout-minutes"] === undefined) {
      problems.push(problem(`ジョブ ${id} に timeout-minutes を付けてください。`, workflow.path));
    }
    return problems;
  });
}

function directDeployProblems(workflow: Workflow, context: Context): Problem[] {
  const pattern = new RegExp(context.spec.release_workflows.direct_deploy_pattern);
  const found = workflow.text
    .replace(LINE_CONTINUATION, " ")
    .split("\n")
    .some((line) => pattern.test(line) && !DRY_RUN.test(line));
  if (!found) {
    return [];
  }
  return [
    problem(
      `wrangler deploy を直接呼ばず、startingpoint-require-ci から始まるアプリの ${context.spec.scripts.production} を呼んでください。`,
      workflow.path,
    ),
  ];
}

const releaseWorkflows: Check = (context) =>
  workflows(context).flatMap((workflow): Problem[] => [
    ...directDeployProblems(workflow, context),
    ...(isRelease(workflow, context)
      ? [...triggerProblems(workflow, context), ...jobProblems(workflow, context)]
      : []),
  ]);

function sameValue(actual: unknown, expected: unknown): boolean {
  return JSON.stringify(actual) === JSON.stringify(expected);
}

const ciWorkflow: Check = (context) => {
  const { file, name, job, triggers, concurrency } = context.spec.ci_workflow;
  const all = workflows(context);
  const ci = all.find((workflow) => workflow.path === file);
  if (ci === undefined) {
    const has_pull_request = all.some((workflow) => workflow.triggers.includes("pull_request"));
    return has_pull_request ? [problem(`CI のワークフローを ${file} に置いてください。`)] : [];
  }
  const problems: Problem[] = [];
  if (ci.name !== name) {
    problems.push(problem(`name を ${name} にしてください。`, file));
  }
  if (!sameValue(ci.on, triggers)) {
    problems.push(
      problem(
        `on を ${JSON.stringify(triggers)} だけにしてください。push では動かしません。`,
        file,
      ),
    );
  }
  if (!sameValue(ci.concurrency, concurrency)) {
    problems.push(problem(`concurrency を ${JSON.stringify(concurrency)} にしてください。`, file));
  }
  if (ci.jobs[job] === undefined) {
    problems.push(problem(`CI のジョブの id を ${job} にしてください。`, file));
  }
  return problems;
};

const ciTests: Check = (context) => {
  const ci = workflows(context).find((workflow) => workflow.path === context.spec.ci_workflow.file);
  if (ci === undefined) {
    return [];
  }
  return Object.entries(ci.jobs)
    .filter(([, job]) => withInputs(job)["run-test"] === false)
    .map(([id]) =>
      problem(
        `ジョブ ${id} の run-test を false にしています。テストを置くか、.github/repository.yml の例外に理由を書いてください。`,
        ci.path,
      ),
    );
};

const reusableCiVersion: Check = (context) => {
  const { repository, sha } = context.spec.reusable_ci;
  return usesLines(context).flatMap(({ path, target }) => {
    const match = REUSABLE.exec(target);
    if (match?.[1] !== repository || match[2] === sha) {
      return [];
    }
    return [problem(`${repository} の Reusable Workflow を ${sha} で呼んでください。`, path)];
  });
};

export const workflowChecks: Record<string, Check> = {
  "pull-request-ci": pullRequestCi,
  "actions-pinned": actionsPinned,
  "release-workflows": releaseWorkflows,
  "ci-workflow": ciWorkflow,
  "ci-tests": ciTests,
  "reusable-ci-version": reusableCiVersion,
};
