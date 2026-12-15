import { parse } from "yaml";

import type { Context, PackageJson } from "../context.ts";
import { problem } from "../finding.ts";
import type { Check, Problem } from "../finding.ts";
import { dependencies } from "./packages.ts";
import { usesLines } from "./workflows.ts";

const PROTOCOL = /^(?:workspace|catalog|link|file|git\+[a-z]+|git|github|https?):/;

const actionsCurrent: Check = (context) =>
  usesLines(context).flatMap(({ path, target }) => {
    const [action = "", ref = ""] = target.split("@");
    const key = action.split("/").slice(0, 2).join("/");
    const pin = context.spec.actions[key];
    if (pin === undefined || ref === pin.sha) {
      return [];
    }
    return [problem(`${action} を ${pin.version} の ${pin.sha} で呼んでください。`, path)];
  });

function allowedVersions(
  context: Context,
  name: string,
  manifest: PackageJson | undefined,
): string[] {
  const expected = context.spec.dependency_versions[name];
  if (expected === undefined) {
    return [];
  }
  const fields = context.spec.dependency_fields;
  const names = new Set(
    manifest === undefined ? [] : dependencies(manifest, fields).map(([n]) => n),
  );
  const also = (expected.also ?? [])
    .filter((entry) => manifest === undefined || entry.with === undefined || names.has(entry.with))
    .map((entry) => entry.version);
  return [expected.version, ...also];
}

function versionProblem(
  context: Context,
  name: string,
  version: string,
  manifest: PackageJson | undefined,
): string | undefined {
  const allowed = allowedVersions(context, name, manifest);
  const alias = /^npm:(@?[^@]+)@(.+)$/.exec(version);
  if (alias !== null && alias[1] !== name) {
    return undefined;
  }
  const bare = alias?.[2] ?? version;
  if (allowed.length === 0 || PROTOCOL.test(version) || allowed.includes(bare)) {
    return undefined;
  }
  return `${name} を ${allowed.join(" か ")} にしてください。今は ${version} です。`;
}

function catalogEntries(context: Context): [string, string][] {
  const text = context.read("pnpm-workspace.yaml");
  if (text === undefined) {
    return [];
  }
  const parsed = parse(text) as { catalog?: unknown; catalogs?: unknown } | null;
  const groups = [
    parsed?.catalog,
    ...Object.values((parsed?.catalogs as Record<string, unknown> | undefined) ?? {}),
  ];
  return groups.flatMap((group) =>
    typeof group === "object" && group !== null
      ? Object.entries(group).filter(
          (entry): entry is [string, string] => typeof entry[1] === "string",
        )
      : [],
  );
}

const dependencyVersions: Check = (context) => {
  const in_manifests = context.manifests.flatMap((pkg): Problem[] =>
    dependencies(pkg.manifest, context.spec.dependency_fields).flatMap(([name, version]) => {
      const message = versionProblem(context, name, version, pkg.manifest);
      return message === undefined ? [] : [problem(message, pkg.path)];
    }),
  );
  const in_catalogs = catalogEntries(context).flatMap(([name, version]): Problem[] => {
    const message = versionProblem(context, name, version, undefined);
    return message === undefined ? [] : [problem(message, "pnpm-workspace.yaml")];
  });
  return [...in_manifests, ...in_catalogs];
};

export const versionChecks: Record<string, Check> = {
  "actions-current": actionsCurrent,
  "dependency-versions": dependencyVersions,
};
