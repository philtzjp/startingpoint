export type Level = "error" | "warning";

export type Rule = {
  id: string;
  level: Level;
  categories: "all" | string[];
  requires?: "package-json";
  description: string;
};

export type FileNameException = {
  extensions: string[];
  pattern: string;
  reason: string;
};

export type ConfigFile = {
  required_in: string[];
};

export type ExemptionKind = {
  permanent: boolean;
  max_months: number;
  description: string;
};

export type ActionPin = {
  sha: string;
  version: string;
};

export type DependencyVersion = {
  version: string;
  also?: { version: string; with?: string }[];
};

export type Spec = {
  categories: Record<string, string>;
  rules: Rule[];
  agents_md: {
    pointer: string;
    sections: string[];
    max_lines: number;
    forbidden_phrases: { phrase: string; reason: string }[];
  };
  exemptions: { kinds: Record<string, ExemptionKind>; warn_days: number };
  gitignore_skills: string[][];
  license_files: string[];
  reusable_ci: { repository: string; sha: string };
  release_workflows: {
    name_pattern: string;
    command_pattern: string;
    allowed_triggers: string[];
    direct_deploy_pattern: string;
    main_guard_pattern: string;
  };
  ci_workflow: {
    file: string;
    name: string;
    job: string;
    triggers: Record<string, unknown>;
    concurrency: { group: string; "cancel-in-progress": boolean };
  };
  wrangler: { files: string[]; max_compatibility_age_months: number };
  actions: Record<string, ActionPin>;
  dependency_versions: Record<string, DependencyVersion>;
  tsconfig_strictness: { files: string; options: Record<string, boolean> };
  fallow_baseline: { files: string; ignored_keys: string[] };
  hooks: {
    commit_msg_files: string[];
    conventions_cli: string;
    canonical: Record<string, string>;
    source: string;
  };
  forbidden_tools: { files: string[]; dependencies: string[] };
  markdown_files: { allowed: string[] };
  file_names: {
    extensions: string[];
    ignored: string[];
    segment: string;
    route_segment: string;
    exceptions: FileNameException[];
  };
  package_manager: { name: string; version: string; field_required_by: string[] };
  node_engine: string;
  dependency_fields: string[];
  scripts: {
    reserved: string[];
    root: string[];
    package: string[];
    by_category: Record<string, { root: string[]; package: string[] }>;
    production: string;
    production_guard: string;
    renamed: Record<string, string>;
  };
  configs: {
    vite: ConfigFile & { file: string; module: string; calls: string[] };
    tsconfig: ConfigFile & { file: string; extends: string[]; forbidden_directory: string };
    fallow: ConfigFile & { files: string[]; extends: string[] };
  };
};
