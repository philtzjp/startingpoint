import { createHash } from "node:crypto";

import { problem } from "../finding.ts";
import type { Check } from "../finding.ts";

const commitMsgHook: Check = ({ read, spec }) => {
  const calls = spec.hooks.commit_msg_files.some((path) =>
    (read(path) ?? "").includes(spec.hooks.conventions_cli),
  );
  if (calls) {
    return [];
  }
  return [
    problem(
      `commit-msg hook が ${spec.hooks.conventions_cli} を呼んでいません。START.md の 6 の手順で置き換えてください。`,
    ),
  ];
};

const gitHooks: Check = ({ read, spec }) =>
  Object.entries(spec.hooks.canonical).flatMap(([path, expected]) => {
    const text = read(path);
    if (text === undefined) {
      return [problem(`${path} がありません。${spec.hooks.source}${path} から取得してください。`)];
    }
    const actual = createHash("sha256").update(text).digest("hex");
    if (actual === expected) {
      return [];
    }
    return [problem(`正本と違います。${spec.hooks.source}${path} で置き換えてください。`, path)];
  });

export const hookChecks: Record<string, Check> = {
  "commit-msg-hook": commitMsgHook,
  "git-hooks": gitHooks,
};
