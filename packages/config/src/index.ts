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
];

const DEFAULT_STAGED: Record<string, string> = {
  "*": "vp check --fix",
};

const DEFAULT_TASKS: NonNullable<RunConfig["tasks"]> = {
  check: "vp check",
  fallow: "fallow",
  verify: { command: [], dependsOn: ["check", "fallow"] },
};

const DEFAULT_FMT: FmtConfig = {
  sortImports: true,
  sortPackageJson: true,
};

const DEFAULT_JS_PLUGINS: readonly JsPlugin[] = [
  { name: "no-comments", specifier: "eslint-plugin-no-comments" },
];

const DEFAULT_LINT_OPTIONS: NonNullable<LintConfig["options"]> = {
  typeAware: true,
  typeCheck: true,
};

const DEFAULT_LINT_RULES: NonNullable<LintConfig["rules"]> = {
  "no-comments/disallowComments": ["error", { allow: [...DEFAULT_NO_COMMENTS_ALLOW] }],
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

function mergeRun(override: RunConfig | undefined): RunConfig {
  const mergedTasks = {
    ...DEFAULT_TASKS,
    ...override?.tasks,
  };
  return {
    ...override,
    tasks: mergedTasks,
  };
}

function mergeFmt(override: FmtConfig | undefined): FmtConfig {
  return {
    ...DEFAULT_FMT,
    ...override,
  };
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
    jsPlugins: mergeJsPlugins(override?.jsPlugins),
    rules: {
      ...DEFAULT_LINT_RULES,
      ...override?.rules,
    },
  };
}

export type PhiltzOverrides = UserConfig;

export function philtz(overrides: PhiltzOverrides = {}): UserConfig {
  const { staged, run, fmt, lint, ...rest } = overrides;
  return {
    ...rest,
    staged: mergeStaged(staged),
    run: mergeRun(run),
    fmt: mergeFmt(fmt),
    lint: mergeLint(lint),
  };
}
