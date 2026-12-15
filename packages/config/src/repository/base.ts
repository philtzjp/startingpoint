import { execFileSync } from "node:child_process";

import type { Environment, Fetch } from "./visibility.ts";

function fromGit(root: string, ref: string, path: string): string | undefined {
  try {
    return execFileSync("git", ["show", `${ref}:${path}`], {
      cwd: root,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      maxBuffer: 64 * 1024 * 1024,
    });
  } catch {
    return undefined;
  }
}

async function fromGitHub(
  env: Environment,
  fetcher: Fetch,
  branch: string,
  path: string,
): Promise<string | undefined> {
  const repository = env["GITHUB_REPOSITORY"];
  const token = env["GITHUB_TOKEN"] ?? env["GH_TOKEN"];
  if (env["CI"] === undefined || repository === undefined || token === undefined || token === "") {
    return undefined;
  }
  try {
    const response = await fetcher(
      `https://api.github.com/repos/${repository}/contents/${encodeURI(path)}?ref=${encodeURIComponent(branch)}`,
      {
        headers: {
          accept: "application/vnd.github.raw+json",
          authorization: `Bearer ${token}`,
          "user-agent": "startingpoint-check-repository",
        },
        signal: AbortSignal.timeout(5000),
      },
    );
    return response.ok ? await response.text() : undefined;
  } catch {
    return undefined;
  }
}

export async function readBase(
  root: string,
  paths: string[],
  env: Environment,
  fetcher: Fetch,
): Promise<Map<string, string>> {
  const branch = env["GITHUB_BASE_REF"] || "main";
  const found = new Map<string, string>();
  for (const path of paths) {
    const text =
      fromGit(root, `origin/${branch}`, path) ?? (await fromGitHub(env, fetcher, branch, path));
    if (text !== undefined) {
      found.set(path, text);
    }
  }
  return found;
}
