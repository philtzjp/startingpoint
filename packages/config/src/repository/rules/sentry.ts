import type { Context, PackageJson } from "../context.ts";
import { problem } from "../finding.ts";
import type { Check, Problem } from "../finding.ts";
import { matchesAny } from "../glob.ts";
import { isRecord, parseJsonc } from "../jsonc.ts";
import { dependencies } from "./packages.ts";

const SOURCE_FILE_PATTERN = /\.(?:[cm]?[jt]sx?|vue)$/;
const RUST_FILE_PATTERN = /\.rs$/;
const TEST_FILE_PATTERN = /(?:^|\/)(?:test|tests|__tests__)\/|\.(?:test|spec)\.[cm]?[jt]sx?$/;
const RUST_TEST_FILE_PATTERN = /(?:^|\/)tests\/|(?:^|\/)tests?\.rs$|_tests\.rs$/;
const CARGO_SENTRY_DEP_PATTERN = /^\s*sentry\s*=/m;
const RUST_FULL_SAMPLE_RATE_PATTERN =
  /\bDEFAULT_TRACES_SAMPLE_RATE\b[^=\n]*=\s*1(?:\.0+)?(?:_?f(?:32|64))?\b/;
const RUST_GUARD_STRUCT_PATTERN =
  /\bstruct\s+([A-Za-z0-9_]+)\s*\{[^}]*\bClientInitGuard\b[^}]*\}/gs;
const DEPRECATED_V10_OPTION_PATTERN = /\b(sendDefaultPii|enableLogs)\s*:/g;
const SERVE_TUNNEL_CALL_PATTERN = /\bserveTunnelIntegration\s*\(([^)]*)\)/g;
const RAW_WAIT_UNTIL_PATTERN = /\.waitUntil\s*\(/;
const MAX_RETRIES_OPTION_PATTERN = /\bmaxRetries\s*:\s*(\d+)/g;

function hasDependency(
  manifest: PackageJson,
  fields: string[],
  predicate: (name: string) => boolean,
): boolean {
  return dependencies(manifest, fields).some(([name]) => predicate(name));
}

function directoryOf(path: string): string {
  const index = path.lastIndexOf("/");
  return index === -1 ? "" : path.slice(0, index);
}

function isInsideDir(file_path: string, dir: string): boolean {
  return dir === "" || file_path === dir || file_path.startsWith(`${dir}/`);
}

function readWranglerConfig(text: string): Record<string, unknown> | undefined {
  const parsed = parseJsonc(text);
  return isRecord(parsed) ? parsed : undefined;
}

function hasVersionMetadataBinding(config: Record<string, unknown>): boolean {
  const version_metadata = config["version_metadata"];
  return (
    isRecord(version_metadata) &&
    typeof version_metadata["binding"] === "string" &&
    version_metadata["binding"].trim() !== ""
  );
}

function hasTracesEnabled(config: Record<string, unknown>): boolean {
  const observability = config["observability"];
  return (
    isRecord(observability) &&
    isRecord(observability["traces"]) &&
    observability["traces"]["enabled"] === true
  );
}

function extractConsumerRetries(config: Record<string, unknown>): number[] {
  const queues = config["queues"];
  if (!isRecord(queues) || !Array.isArray(queues["consumers"])) {
    return [];
  }
  return queues["consumers"]
    .filter((entry): entry is Record<string, unknown> => isRecord(entry))
    .map((entry) => entry["max_retries"])
    .filter((value): value is number => typeof value === "number");
}

function checkQueueRetriesInDir(
  consumer_retries: number[],
  dir: string,
  files: string[],
  read: (file_path: string) => string | undefined,
): Problem[] {
  if (consumer_retries.length === 0) {
    return [];
  }
  const problems: Problem[] = [];
  for (const file_path of files) {
    if (
      !isInsideDir(file_path, dir) ||
      !SOURCE_FILE_PATTERN.test(file_path) ||
      TEST_FILE_PATTERN.test(file_path)
    ) {
      continue;
    }
    const source = read(file_path) ?? "";
    for (const match of source.matchAll(MAX_RETRIES_OPTION_PATTERN)) {
      const parsed_retries = Number(match[1]);
      if (!consumer_retries.includes(parsed_retries)) {
        problems.push(
          problem(
            `Queue の maxRetries (${parsed_retries}) が wrangler の max_retries (${consumer_retries.join(", ")}) と一致しません。`,
            file_path,
          ),
        );
      }
    }
  }
  return problems;
}

function checkWranglerForSentry(
  path: string,
  config: Record<string, unknown>,
  dir: string,
  files: string[],
  read: (file_path: string) => string | undefined,
): Problem[] {
  const problems: Problem[] = [];
  if (!hasVersionMetadataBinding(config)) {
    problems.push(
      problem(
        "@sentry/cloudflare を使う Worker の wrangler 設定に version_metadata (CF_VERSION_METADATA) を追加してください。",
        path,
      ),
    );
  }
  if (hasTracesEnabled(config)) {
    problems.push(
      problem(
        "@sentry/cloudflare と Workers tracing (observability.traces.enabled: true) を併用しないでください。",
        path,
      ),
    );
  }
  problems.push(...checkQueueRetriesInDir(extractConsumerRetries(config), dir, files, read));
  return problems;
}

function checkDeprecatedOptions(file_path: string, source: string): Problem[] {
  const deprecated_found = new Set<string>();
  for (const match of source.matchAll(DEPRECATED_V10_OPTION_PATTERN)) {
    if (match[1] !== undefined) {
      deprecated_found.add(match[1]);
    }
  }
  return [...deprecated_found].map((option_name) =>
    problem(
      `Sentry v11 で廃止されたオプション ${option_name} が残っています。dataCollection または consoleLoggingIntegration へ置き換えてください。`,
      file_path,
    ),
  );
}

function checkServeTunnelCalls(file_path: string, source: string): Problem[] {
  const problems: Problem[] = [];
  for (const match of source.matchAll(SERVE_TUNNEL_CALL_PATTERN)) {
    const args_text = match[1] ?? "";
    if (!/\ballowedDsns\b/.test(args_text)) {
      problems.push(
        problem("serveTunnelIntegration には allowedDsns を明示的に指定してください。", file_path),
      );
    }
  }
  return problems;
}

function checkSourceFile(file_path: string, source: string, in_worker_package: boolean): Problem[] {
  const problems: Problem[] = [];
  const mentions_sentry =
    source.includes("@sentry/") ||
    source.includes("@startingpoint/runtime/sentry") ||
    file_path.toLowerCase().includes("sentry");
  if (mentions_sentry) {
    problems.push(...checkDeprecatedOptions(file_path, source));
    problems.push(...checkServeTunnelCalls(file_path, source));
  }
  if (in_worker_package && RAW_WAIT_UNTIL_PATTERN.test(source)) {
    problems.push(
      problem(
        "生の waitUntil を直接呼ばず、@startingpoint/runtime/sentry の defer を使ってください。",
        file_path,
      ),
    );
  }
  return problems;
}

function collectWorkerSentryDirs(context: Context): string[] {
  return context.manifests
    .filter(
      (entry) =>
        entry.manifest.name !== "@startingpoint/runtime" &&
        hasDependency(
          entry.manifest,
          context.spec.dependency_fields,
          (name) => name === "@sentry/cloudflare" || name === "@sentry/nuxt",
        ),
    )
    .map((entry) => directoryOf(entry.path));
}

function isSkippedSourcePath(file_path: string): boolean {
  return (
    !SOURCE_FILE_PATTERN.test(file_path) ||
    TEST_FILE_PATTERN.test(file_path) ||
    file_path === "packages/runtime/src/sentry.ts" ||
    file_path === "packages/config/src/repository/rules/sentry.ts"
  );
}

function checkWranglerFile(
  file_path: string,
  context: Context,
  worker_sentry_dirs: string[],
): Problem[] {
  const dir = directoryOf(file_path);
  if (!worker_sentry_dirs.includes(dir)) {
    return [];
  }
  const config = readWranglerConfig(context.read(file_path) ?? "");
  return config !== undefined && config["main"] !== undefined
    ? checkWranglerForSentry(file_path, config, dir, context.files, context.read)
    : [];
}

function hasRustSentryCrate(context: Context): boolean {
  return context.files.some((file_path) => {
    if (file_path !== "Cargo.toml" && !file_path.endsWith("/Cargo.toml")) {
      return false;
    }
    if (matchesAny(file_path, context.spec.file_names.ignored)) {
      return false;
    }
    return CARGO_SENTRY_DEP_PATTERN.test(context.read(file_path) ?? "");
  });
}

function stripRustTestAndComments(source: string): string {
  const prod_only = source.split("#[cfg(test)]")[0] ?? "";
  return prod_only.replace(/\/\/[^\n]*/g, "");
}

function hasInfoInRustLogLayer(prod_source: string): boolean {
  const marker = "LogLayer::new";
  const start = prod_source.indexOf(marker);
  if (start === -1) {
    return false;
  }
  const rest = prod_source.slice(start);
  const next_fn = rest.search(/\n\s*(?:pub(?:\([^)]*\))?\s+)?fn\s+/);
  const block = next_fn === -1 ? rest : rest.slice(0, next_fn);
  return /\bLevel::INFO\b/.test(block);
}

function checkRustSentryFile(file_path: string, raw_source: string): Problem[] {
  if (
    !RUST_FILE_PATTERN.test(file_path) ||
    RUST_TEST_FILE_PATTERN.test(file_path) ||
    !raw_source.includes("sentry::")
  ) {
    return [];
  }
  const prod = stripRustTestAndComments(raw_source);
  const problems: Problem[] = [];
  if (RUST_FULL_SAMPLE_RATE_PATTERN.test(prod)) {
    problems.push(
      problem(
        "DEFAULT_TRACES_SAMPLE_RATE に 1.0 を固定せず、低い既定値 (0.05 など) と環境変数による動的引き上げを使ってください。",
        file_path,
      ),
    );
  }
  if (hasInfoInRustLogLayer(prod)) {
    problems.push(
      problem(
        "Sentry の LogLayer に Level::INFO を流さず、WARN と ERROR に限定してください (INFO は BreadcrumbLayer に留めます)。",
        file_path,
      ),
    );
  }
  for (const match of prod.matchAll(RUST_GUARD_STRUCT_PATTERN)) {
    const guard_name = match[1];
    if (guard_name !== undefined) {
      const drop_pattern = new RegExp(`\\bimpl\\s+Drop\\s+for\\s+${guard_name}\\b`);
      if (!drop_pattern.test(prod)) {
        problems.push(
          problem(
            `${guard_name} に impl Drop を実装し、短命プロセスや早期終了でもセッション終了とフラッシュが行われるようにしてください。`,
            file_path,
          ),
        );
      }
    }
  }
  return problems;
}

function checkSingleFile(
  file_path: string,
  context: Context,
  wrangler_names: Set<string>,
  worker_sentry_dirs: string[],
  has_rust_sentry: boolean,
): Problem[] {
  if (matchesAny(file_path, context.spec.file_names.ignored)) {
    return [];
  }
  const basename = file_path.split("/").pop() ?? "";
  if (wrangler_names.has(basename)) {
    return checkWranglerFile(file_path, context, worker_sentry_dirs);
  }
  if (has_rust_sentry && RUST_FILE_PATTERN.test(file_path)) {
    return checkRustSentryFile(file_path, context.read(file_path) ?? "");
  }
  if (isSkippedSourcePath(file_path)) {
    return [];
  }
  const source = context.read(file_path);
  if (source === undefined) {
    return [];
  }
  const in_worker = worker_sentry_dirs.some((sentry_dir) => isInsideDir(file_path, sentry_dir));
  return checkSourceFile(file_path, source, in_worker);
}

const sentryConfig: Check = (context) => {
  const wrangler_names = new Set(context.spec.wrangler.files);
  const worker_sentry_dirs = collectWorkerSentryDirs(context);
  const has_rust_sentry = hasRustSentryCrate(context);
  return context.files.flatMap((file_path) =>
    checkSingleFile(file_path, context, wrangler_names, worker_sentry_dirs, has_rust_sentry),
  );
};

export const sentryChecks: Record<string, Check> = {
  "sentry-config": sentryConfig,
};
