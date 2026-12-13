import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vite-plus/test";

const BIN = fileURLToPath(new URL("../bin/require-ci.mjs", import.meta.url));

function run(env: Record<string, string>, args: string[] = []) {
  return spawnSync(process.execPath, [BIN, ...args], { env, encoding: "utf8" });
}

describe("require-ci", () => {
  it("exits non-zero outside GitHub Actions even when the token is set", () => {
    const result = run({ CLOUDFLARE_API_TOKEN: "token" });

    expect(result.status).toBe(1);
    expect(result.stderr).toContain("GitHub Actions");
  });

  it("exits non-zero when GITHUB_ACTIONS is not exactly true", () => {
    const result = run({ GITHUB_ACTIONS: "false", CLOUDFLARE_API_TOKEN: "token" });

    expect(result.status).toBe(1);
  });

  it("exits non-zero when the token is missing or empty", () => {
    expect(run({ GITHUB_ACTIONS: "true" }).status).toBe(1);

    const empty = run({ GITHUB_ACTIONS: "true", CLOUDFLARE_API_TOKEN: "" });
    expect(empty.status).toBe(1);
    expect(empty.stderr).toContain("CLOUDFLARE_API_TOKEN");
  });

  it("exits zero in GitHub Actions with the token set", () => {
    const result = run({ GITHUB_ACTIONS: "true", CLOUDFLARE_API_TOKEN: "token" });

    expect(result.status).toBe(0);
  });

  it("checks the variables given as arguments instead of the default", () => {
    const base = { GITHUB_ACTIONS: "true", CLOUDFLARE_API_TOKEN: "token" };

    expect(run(base, ["CLOUDFLARE_ACCOUNT_ID"]).status).toBe(1);
    expect(run({ ...base, CLOUDFLARE_ACCOUNT_ID: "id" }, ["CLOUDFLARE_ACCOUNT_ID"]).status).toBe(0);
  });
});
