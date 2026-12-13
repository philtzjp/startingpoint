#!/usr/bin/env node
const DEFAULT_REQUIRED = ["CLOUDFLARE_API_TOKEN"];

export function findViolation(env, required) {
  if (env.GITHUB_ACTIONS !== "true") {
    return "本番向けの処理は GitHub Actions の中でだけ実行できます。手元では実行しないでください。";
  }
  const missing = required.filter((name) => !env[name]);
  if (missing.length > 0) {
    return `GitHub Environment の設定に ${missing.join(", ")} がありません。`;
  }
  return null;
}

const args = process.argv.slice(2);
const violation = findViolation(process.env, args.length > 0 ? args : DEFAULT_REQUIRED);
if (violation !== null) {
  console.error(`require-ci: ${violation}`);
  process.exit(1);
}
