import { problem } from "../finding.ts";
import type { Check } from "../finding.ts";
import { matchesAny } from "../glob.ts";
import type { Spec } from "../spec.ts";

const SEGMENTS = /\[{1,2}[^\]]*\]{1,2}|[^.]+/g;

function splitName(path: string): { extension: string; segments: string[] } | undefined {
  const name = path.split("/").pop() ?? "";
  const dot = name.lastIndexOf(".");
  if (name.startsWith(".") || dot <= 0) {
    return undefined;
  }
  return { extension: name.slice(dot + 1), segments: name.slice(0, dot).match(SEGMENTS) ?? [] };
}

function isAllowedSegment(segment: string, rules: Spec["file_names"]): boolean {
  return new RegExp(rules.segment).test(segment) || new RegExp(rules.route_segment).test(segment);
}

function matchesException(extension: string, segment: string, rules: Spec["file_names"]): boolean {
  return rules.exceptions.some(
    (exception) =>
      exception.extensions.includes(extension) && new RegExp(exception.pattern).test(segment),
  );
}

export function isAllowedFileName(path: string, rules: Spec["file_names"]): boolean {
  const parsed = splitName(path);
  if (parsed === undefined || !rules.extensions.includes(parsed.extension)) {
    return true;
  }
  const [first = "", ...rest] = parsed.segments;
  const firstAllowed =
    isAllowedSegment(first, rules) || matchesException(parsed.extension, first, rules);
  return firstAllowed && rest.every((segment) => isAllowedSegment(segment, rules));
}

const fileNames: Check = ({ files, spec }) =>
  files
    .filter((path) => !matchesAny(path, spec.file_names.ignored))
    .filter((path) => !isAllowedFileName(path, spec.file_names))
    .map((path) => problem("ファイル名を kebab-case にしてください。", path));

export const fileNameChecks: Record<string, Check> = {
  "file-names": fileNames,
};
