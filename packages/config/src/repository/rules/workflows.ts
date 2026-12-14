import { parse } from "yaml";

import type { Context } from "../context.ts";
import { type Check, type Problem, problem } from "../finding.ts";

type Workflow = {
  path: string;
  text: string;
  triggers: string[];
  name: string;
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

function readWorkflow({ read }: Context, path: string): Workflow | undefined {
  const text = read(path);
  if (text === undefined) {
    return undefined;
  }
  try {
    const parsed = parse(text) as { on?: unknown; name?: unknown } | null;
    const name = typeof parsed?.name === "string" ? parsed.name : "";
    return { path, text, triggers: triggersOf(parsed?.on), name };
  } catch {
    return { path, text, triggers: [], name: "" };
  }
}

function workflows(context: Context): Workflow[] {
  return context.files
    .filter((path) => WORKFLOW.test(path))
    .flatMap((path) => readWorkflow(context, path) ?? []);
}

function usesLines(context: Context): { path: string; target: string; comment: string }[] {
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

const releaseWorkflows: Check = (context) => {
  const allowed = new Set(context.spec.release_workflows.allowed_triggers);
  return workflows(context)
    .filter((workflow) => isRelease(workflow, context))
    .flatMap((workflow): Problem[] => {
      const extra = workflow.triggers.filter((trigger) => !allowed.has(trigger));
      if (extra.length === 0) {
        return [];
      }
      const message = `デプロイやリリースのワークフローは workflow_dispatch だけで起動します。${extra.join(", ")} を外してください。`;
      return [problem(message, workflow.path)];
    });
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
  "reusable-ci-version": reusableCiVersion,
};
