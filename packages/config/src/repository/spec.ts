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

export type Spec = {
  categories: Record<string, string>;
  rules: Rule[];
  agents_md: { pointer: string; sections: string[] };
  gitignore_skills: string[][];
  license_files: string[];
  reusable_ci: { repository: string; sha: string };
  release_workflows: { name_pattern: string; command_pattern: string; allowed_triggers: string[] };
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
