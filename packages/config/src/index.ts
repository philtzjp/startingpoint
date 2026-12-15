import { defineConfig as defineVitePlusConfig } from "vite-plus";
import type { UserConfig } from "vite-plus";

type StagedConfig = NonNullable<UserConfig["staged"]>;
type RunConfig = NonNullable<UserConfig["run"]>;
type FmtConfig = NonNullable<UserConfig["fmt"]>;
type LintConfig = NonNullable<UserConfig["lint"]>;
type JsPlugin = NonNullable<LintConfig["jsPlugins"]>[number];

const DEFAULT_NO_COMMENTS_ALLOW: readonly string[] = [
  "oxlint-disable",
  "oxlint-enable",
  String.raw`fallow-ignore-(?:next-line|file) \S`,
  String.raw`@vitest-environment \S+$`,
  String.raw`v8 ignore (?:start|stop|next|file|if|else)\b`,
  "@vite-ignore $",
  "/ <reference (?:types|path|lib)=",
  "/usr/bin/env node$",
  String.raw`^\* @deprecated Use \w+\. $`,
];

const DEFAULT_STAGED: Record<string, string> = {
  "*": "vp check --fix",
};

type Tasks = NonNullable<RunConfig["tasks"]>;
type TaskDefinition = Tasks[string];

const VERIFY_STEPS: readonly string[] = ["check", "fallow", "repository"];

const DEFAULT_TASKS: Tasks = {
  check: "vp check",
  fallow: "fallow",
  repository: { command: "startingpoint-check-repository", cache: false },
  verify: { command: [], dependsOn: [...VERIFY_STEPS] },
};

const DEFAULT_FMT: FmtConfig = {
  printWidth: 100,
  tabWidth: 2,
  useTabs: false,
  semi: true,
  singleQuote: false,
  trailingComma: "all",
  sortImports: true,
  sortPackageJson: true,
};

const FMT_OVERRIDABLE: readonly string[] = ["ignorePatterns"];

const DEFAULT_JS_PLUGINS: readonly JsPlugin[] = [
  { name: "no-comments", specifier: "eslint-plugin-no-comments" },
  { name: "startingpoint", specifier: "@startingpoint/config/lint" },
];

const DEFAULT_LINT_PLUGINS: readonly string[] = ["import", "typescript"];

const DEFAULT_LINT_OPTIONS: NonNullable<LintConfig["options"]> = {
  typeAware: true,
  typeCheck: true,
};

const DEFAULT_LINT_RULES: NonNullable<LintConfig["rules"]> = {
  "no-comments/disallowComments": ["error", { allow: [...DEFAULT_NO_COMMENTS_ALLOW] }],
  "typescript/consistent-type-imports": [
    "error",
    { prefer: "type-imports", fixStyle: "separate-type-imports", disallowTypeAnnotations: false },
  ],
  "import/consistent-type-specifier-style": ["error", "prefer-top-level"],
  "startingpoint/import-extension": "error",
  "startingpoint/snake-case-locals": "error",
};

function mergeStaged(override: StagedConfig | undefined): StagedConfig {
  if (override === undefined) {
    return { ...DEFAULT_STAGED };
  }
  if (typeof override === "function") {
    return override;
  }
  return { ...DEFAULT_STAGED, ...override };
}

function withVerifySteps(verify: TaskDefinition | undefined): TaskDefinition {
  if (verify === undefined) {
    return { command: [], dependsOn: [...VERIFY_STEPS] };
  }
  if (typeof verify === "string" || Array.isArray(verify)) {
    return { command: verify, dependsOn: [...VERIFY_STEPS] };
  }
  const dependsOn = verify.dependsOn ?? [];
  const missing = VERIFY_STEPS.filter((step) => !dependsOn.includes(step));
  return { ...verify, dependsOn: [...missing, ...dependsOn] };
}

function mergeRun(override: RunConfig | undefined): RunConfig {
  const mergedTasks = {
    ...DEFAULT_TASKS,
    ...override?.tasks,
  };
  return {
    ...override,
    tasks: { ...mergedTasks, verify: withVerifySteps(mergedTasks["verify"]) },
  };
}

function mergeFmt(override: FmtConfig | undefined): FmtConfig {
  const fixed = Object.keys(override ?? {}).filter((key) => !FMT_OVERRIDABLE.includes(key));
  if (fixed.length > 0) {
    throw new Error(
      `fmt の ${fixed.join(", ")} は @startingpoint/config の既定から変えられません。書けるのは ${FMT_OVERRIDABLE.join(", ")} だけです。`,
    );
  }
  return {
    ...DEFAULT_FMT,
    ...override,
  };
}

function mergePlugins(override: LintConfig["plugins"]): NonNullable<LintConfig["plugins"]> {
  return [...new Set([...DEFAULT_LINT_PLUGINS, ...(override ?? [])])] as NonNullable<
    LintConfig["plugins"]
  >;
}

function jsPluginKey(plugin: JsPlugin): string {
  return typeof plugin === "string" ? plugin : plugin.name;
}

function mergeJsPlugins(override: LintConfig["jsPlugins"]): JsPlugin[] {
  if (override === undefined || override === null) {
    return [...DEFAULT_JS_PLUGINS];
  }
  const byKey = new Map<string, JsPlugin>();
  for (const plugin of DEFAULT_JS_PLUGINS) {
    byKey.set(jsPluginKey(plugin), plugin);
  }
  for (const plugin of override) {
    byKey.set(jsPluginKey(plugin), plugin);
  }
  return [...byKey.values()];
}

function mergeLint(override: LintConfig | undefined): LintConfig {
  return {
    ...override,
    options: {
      ...DEFAULT_LINT_OPTIONS,
      ...override?.options,
    },
    plugins: mergePlugins(override?.plugins),
    jsPlugins: mergeJsPlugins(override?.jsPlugins),
    rules: {
      ...DEFAULT_LINT_RULES,
      ...override?.rules,
    },
  };
}

export type ConfigOverrides = UserConfig;

export function defineConfig(overrides: ConfigOverrides = {}): UserConfig {
  const { staged, run, fmt, lint, ...rest } = overrides;
  return defineVitePlusConfig({
    ...rest,
    staged: mergeStaged(staged),
    run: mergeRun(run),
    fmt: mergeFmt(fmt),
    lint: mergeLint(lint),
  });
}

/** @deprecated Use defineConfig. */
export const philtz = defineConfig;

/** @deprecated Use ConfigOverrides. */
export type PhiltzOverrides = ConfigOverrides;
