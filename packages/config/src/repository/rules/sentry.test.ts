import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { describe, expect, it } from "vite-plus/test";

import { loadSpec } from "../../repository.ts";
import { checkRepository } from "../check.ts";
import type { Fetch } from "../visibility.ts";

const REPOSITORY_ROOT = new URL("../../../../../", import.meta.url);
const SPEC = loadSpec();
const offline: Fetch = () => Promise.reject(new Error("offline"));

function canonicalHook(name: string): string {
  return readFileSync(new URL(`.vite-hooks/${name}`, REPOSITORY_ROOT), "utf8");
}

function makeTempRepo(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), "sentry-rule-"));
  const base: Record<string, string> = {
    ".github/repository.yml": "category: typescript\nvisibility: private\n",
    ".github/workflows/ci.yml": [
      "name: ci",
      "on:",
      "  pull_request:",
      "    branches: [main]",
      "concurrency:",
      "  group: ci-${{ github.event.pull_request.number || github.ref }}",
      "  cancel-in-progress: true",
      "jobs:",
      "  verify:",
      `    uses: philtzjp/.github/.github/workflows/ts-ci.yml@${SPEC.reusable_ci.sha}`,
      "",
    ].join("\n"),
    ".gitignore": ".agents/skills/\n.claude/skills/\nskills-lock.json\nnode_modules/\n",
    "AGENTS.md": `## 開発ルール\n\n${SPEC.agents_md.pointer} を読む\n\n## コメント\n\n## デプロイ\n`,
    ".vite-hooks/commit-msg": canonicalHook("commit-msg"),
    ".vite-hooks/pre-commit": canonicalHook("pre-commit"),
    ".vite-hooks/pre-push": canonicalHook("pre-push"),
    "package.json": JSON.stringify({
      private: true,
      scripts: { build: "vp run -r build", skills: "vp dlx skills", prepare: "vp config" },
      devDependencies: {
        "vite-plus": "1.7.0",
        "@startingpoint/config": "https://example.com/config.tgz",
      },
      devEngines: { packageManager: { name: "pnpm", version: "12.29.0", onFail: "download" } },
      engines: { node: ">=26.13.1" },
    }),
    "pnpm-workspace.yaml": 'packages:\n  - "apps/*"\n',
    "vite.config.ts":
      'import { defineConfig } from "@startingpoint/config";\n\nexport default defineConfig();\n',
    "tsconfig.json": '{ "extends": "@startingpoint/config/tsconfig" }\n',
    ".fallowrc.jsonc": '{\n  "extends": "npm:@startingpoint/config/fallow.jsonc"\n}\n',
    ...files,
  };
  for (const [path, content] of Object.entries(base)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), content);
  }
  return root;
}

describe("sentry-config and dependency-versions rules", () => {
  it("flags missing version_metadata, traces enabled, missing allowedDsns, queue mismatch, raw waitUntil, and v10 options", async () => {
    const root = makeTempRepo({
      "apps/api/package.json": JSON.stringify({
        name: "@sample/api",
        private: true,
        dependencies: {
          "@sentry/cloudflare": "10.70.0",
          "@opentelemetry/api": "1.9.0",
        },
      }),
      "apps/api/wrangler.jsonc": JSON.stringify({
        name: "sample-api",
        main: "src/index.ts",
        workers_dev: false,
        compatibility_date: "2026-11-01",
        observability: {
          enabled: true,
          logs: { enabled: true },
          traces: { enabled: true },
        },
        queues: {
          consumers: [{ queue: "jobs", max_retries: 2 }],
        },
      }),
      "apps/api/src/index.ts": [
        'import { serveTunnelIntegration } from "@sentry/cloudflare";',
        "export const opts = {",
        "  sendDefaultPii: false,",
        "  enableLogs: true,",
        "  integrations: [serveTunnelIntegration()],",
        "};",
        "export const queue = { maxRetries: 5 };",
        "export function run(ctx: { waitUntil: (p: Promise<void>) => void }) {",
        "  ctx.waitUntil(Promise.resolve());",
        "}",
      ].join("\n"),
    });

    const result = await checkRepository({
      root,
      spec: SPEC,
      env: {},
      today: "2026-12-17",
      fetcher: offline,
    });

    const sentry_messages = result.findings
      .filter((finding) => finding.rule === "sentry-config")
      .map((finding) => finding.message);
    const dep_messages = result.findings
      .filter((finding) => finding.rule === "dependency-versions")
      .map((finding) => finding.message);

    expect(sentry_messages.some((message) => message.includes("version_metadata"))).toBe(true);
    expect(
      sentry_messages.some((message) => message.includes("observability.traces.enabled")),
    ).toBe(true);
    expect(sentry_messages.some((message) => message.includes("allowedDsns"))).toBe(true);
    expect(sentry_messages.some((message) => message.includes("maxRetries"))).toBe(true);
    expect(sentry_messages.some((message) => message.includes("waitUntil"))).toBe(true);
    expect(sentry_messages.some((message) => message.includes("sendDefaultPii"))).toBe(true);
    expect(sentry_messages.some((message) => message.includes("enableLogs"))).toBe(true);
    expect(dep_messages.some((message) => message.includes("@sentry/cloudflare"))).toBe(true);
    expect(dep_messages.some((message) => message.includes("@opentelemetry/api"))).toBe(true);
  });

  it("passes cleanly for a compliant Sentry v11 Worker configuration", async () => {
    const root = makeTempRepo({
      "apps/api/package.json": JSON.stringify({
        name: "@sample/api",
        private: true,
        dependencies: {
          "@sentry/cloudflare": "11.27.0",
          "@opentelemetry/api": "1.10.0",
        },
      }),
      "apps/api/wrangler.jsonc": JSON.stringify({
        name: "sample-api",
        main: "src/index.ts",
        workers_dev: false,
        compatibility_date: "2026-11-01",
        version_metadata: { binding: "CF_VERSION_METADATA" },
        observability: {
          enabled: true,
          logs: { enabled: true },
        },
        queues: {
          consumers: [{ queue: "jobs", max_retries: 2 }],
        },
      }),
      "apps/api/src/index.ts": [
        'import { serveTunnelIntegration } from "@sentry/cloudflare";',
        'import { defer, wrapQueueConsumer } from "@startingpoint/runtime/sentry";',
        'export const tunnel = serveTunnelIntegration({ allowedDsns: ["https://k@o.ingest.us.sentry.io/1"] });',
        "export const queue = wrapQueueConsumer(async () => undefined, { maxRetries: 2 });",
        "export function run(ctx: { waitUntil: (p: Promise<void>) => void }) {",
        '  defer(ctx, "bg", Promise.resolve());',
        "}",
      ].join("\n"),
    });

    const result = await checkRepository({
      root,
      spec: SPEC,
      env: {},
      today: "2026-12-17",
      fetcher: offline,
    });

    const sentry_findings = result.findings.filter((finding) => finding.rule === "sentry-config");
    const dep_findings = result.findings.filter(
      (finding) => finding.rule === "dependency-versions",
    );
    expect(sentry_findings).toEqual([]);
    expect(dep_findings).toEqual([]);
  });

  it("flags Rust sentry telemetry with 1.0 default trace rate, INFO in LogLayer, or missing Drop on ClientInitGuard wrapper", async () => {
    const bad_root = makeTempRepo({
      "packages/log/Cargo.toml": '[package]\nname = "log"\n[dependencies]\nsentry = "0.49.6"\n',
      "packages/log/src/telemetry.rs": [
        "use sentry::ClientInitGuard;",
        "pub const DEFAULT_TRACES_SAMPLE_RATE: f32 = 1.0;",
        "pub struct SentryTelemetryGuard {",
        "    _guard: Option<ClientInitGuard>,",
        "}",
        "pub fn sentryLogLayer() {",
        "    let _ = sentry::integrations::tracing::LogLayer::new();",
        "    let _ = tracing::Level::INFO;",
        "}",
      ].join("\n"),
    });

    const bad_result = await checkRepository({
      root: bad_root,
      spec: SPEC,
      env: {},
      today: "2026-12-17",
      fetcher: offline,
    });
    const bad_messages = bad_result.findings
      .filter((finding) => finding.rule === "sentry-config")
      .map((finding) => finding.message);

    expect(bad_messages.some((message) => message.includes("DEFAULT_TRACES_SAMPLE_RATE"))).toBe(
      true,
    );
    expect(bad_messages.some((message) => message.includes("LogLayer"))).toBe(true);
    expect(bad_messages.some((message) => message.includes("SentryTelemetryGuard"))).toBe(true);

    const good_root = makeTempRepo({
      "packages/log/Cargo.toml": '[package]\nname = "log"\n[dependencies]\nsentry = "0.49.6"\n',
      "packages/log/src/telemetry.rs": [
        "use sentry::ClientInitGuard;",
        "pub const DEFAULT_TRACES_SAMPLE_RATE: f32 = 0.05;",
        "pub struct SentryTelemetryGuard {",
        "    _guard: Option<ClientInitGuard>,",
        "}",
        "impl Drop for SentryTelemetryGuard {",
        "    fn drop(&mut self) {}",
        "}",
        "pub fn sentryLogLayer() {",
        "    let _ = sentry::integrations::tracing::LogLayer::new();",
        "    let _ = tracing::Level::WARN;",
        "}",
        "pub fn sentryBreadcrumbLayer() {",
        "    let _ = sentry::integrations::tracing::BreadcrumbLayer::new();",
        "    let _ = tracing::Level::INFO;",
        "}",
      ].join("\n"),
    });

    const good_result = await checkRepository({
      root: good_root,
      spec: SPEC,
      env: {},
      today: "2026-12-17",
      fetcher: offline,
    });
    const good_findings = good_result.findings.filter(
      (finding) => finding.rule === "sentry-config",
    );
    expect(good_findings).toEqual([]);
  });
});
