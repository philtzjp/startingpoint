import type { Visibility } from "./settings.ts";

export type Fetch = (url: string, init: RequestInit) => Promise<Response>;

export type Environment = Record<string, string | undefined>;

function headers(env: Environment): Record<string, string> {
  const token = env["GITHUB_TOKEN"] ?? env["GH_TOKEN"];
  const base = {
    accept: "application/vnd.github+json",
    "user-agent": "startingpoint-check-repository",
  };
  return token === undefined || token === "" ? base : { ...base, authorization: `Bearer ${token}` };
}

export async function fetchVisibility(
  env: Environment,
  fetcher: Fetch,
): Promise<Visibility | undefined> {
  const repository = env["GITHUB_REPOSITORY"];
  if (env["CI"] === undefined || repository === undefined || !repository.includes("/")) {
    return undefined;
  }
  try {
    const response = await fetcher(`https://api.github.com/repos/${repository}`, {
      headers: headers(env),
      signal: AbortSignal.timeout(5000),
    });
    if (response.status === 404) {
      return "private";
    }
    if (!response.ok) {
      return undefined;
    }
    const body = (await response.json()) as { private?: unknown };
    return body.private === true ? "private" : "public";
  } catch {
    return undefined;
  }
}
