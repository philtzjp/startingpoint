import type { Context, PackageJson, WorkspacePackage } from "../context.ts";
import { problem } from "../finding.ts";
import type { Check, Problem } from "../finding.ts";

const EXACT = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;
const PROTOCOL = /^(?:workspace|catalog|link|file|git\+[a-z]+|git|github|https?):/;

export function dependencies(manifest: PackageJson, fields: string[]): [string, string][] {
  return fields.flatMap((field) => {
    const value = manifest[field];
    if (typeof value !== "object" || value === null) {
      return [];
    }
    return Object.entries(value).filter(
      (entry): entry is [string, string] => typeof entry[1] === "string",
    );
  });
}

export function isExact(version: string): boolean {
  if (PROTOCOL.test(version)) {
    return true;
  }
  if (version.startsWith("npm:")) {
    return isExact(version.slice(version.lastIndexOf("@") + 1));
  }
  return EXACT.test(version);
}

function scriptsOf(pkg: WorkspacePackage): string[] {
  return Object.keys(pkg.manifest.scripts ?? {});
}

function rootManifest({ packages }: Context): PackageJson | undefined {
  return packages.find((pkg) => pkg.root)?.manifest;
}

const packageJson: Check = ({ exists }) =>
  exists("package.json") ? [] : [problem("ルートに package.json がありません。")];

const packageManager: Check = (context) => {
  const manifest = rootManifest(context);
  if (manifest === undefined) {
    return [];
  }
  const { name, version, field_required_by } = context.spec.package_manager;
  const problems: Problem[] = [];
  const declared = manifest.devEngines?.packageManager;
  if (declared?.name !== name || declared.version !== version) {
    problems.push(
      problem(`devEngines.packageManager を ${name} ${version} にしてください。`, "package.json"),
    );
  }
  const requiredBy = field_required_by.filter((tool) =>
    context.packages.some((pkg) =>
      dependencies(pkg.manifest, context.spec.dependency_fields).some(([n]) => n === tool),
    ),
  );
  if (manifest.packageManager !== undefined && requiredBy.length === 0) {
    problems.push(
      problem("packageManager を消してください。版は devEngines で固定します。", "package.json"),
    );
  }
  return problems;
};

const nodeVersion: Check = (context) => {
  const expected = context.spec.node_engine;
  if (rootManifest(context)?.engines?.node === expected) {
    return [];
  }
  return [problem(`engines.node を "${expected}" にしてください。`, "package.json")];
};

const exactVersions: Check = ({ manifests, spec }) =>
  manifests.flatMap((pkg) =>
    dependencies(pkg.manifest, spec.dependency_fields)
      .filter(([, version]) => !isExact(version))
      .map(([name, version]) =>
        problem(`${name} の "${version}" を完全な版に固定してください。`, pkg.path),
      ),
  );

const reservedScriptNames: Check = ({ packages, spec }) =>
  packages.flatMap((pkg) =>
    scriptsOf(pkg)
      .filter((script) => spec.scripts.reserved.includes(script))
      .map((script) =>
        problem(
          `"${script}" は pnpm の組み込みコマンドの名前です。pnpm がスクリプトを代わりに実行します。名前を変えてください。`,
          pkg.path,
        ),
      ),
  );

function allowedScripts(context: Context, root: boolean): Set<string> {
  const { scripts } = context.spec;
  const extra = scripts.by_category[context.settings.category];
  const listed = root
    ? [...scripts.root, ...(extra?.root ?? [])]
    : [...scripts.package, ...(extra?.package ?? [])];
  return new Set([...listed, ...context.settings.scripts.map((s) => s.name), ...scripts.reserved]);
}

function offListMessage(script: string, renamed: Record<string, string>): string {
  const replacement = renamed[script];
  if (replacement !== undefined) {
    return `"${script}" は "${replacement}" に名前を変えてください。`;
  }
  return `"${script}" は決まった名前にありません。名前を変えるか、.github/repository.yml の scripts に理由と一緒に書いてください。`;
}

const scriptNames: Check = (context) =>
  context.packages.flatMap((pkg) => {
    const allowed = allowedScripts(context, pkg.root);
    return scriptsOf(pkg)
      .filter((script) => !allowed.has(script))
      .map((script) => problem(offListMessage(script, context.spec.scripts.renamed), pkg.path));
  });

const productionScript: Check = ({ packages, spec }) =>
  packages.flatMap((pkg): Problem[] => {
    const name = spec.scripts.production;
    const command = pkg.manifest.scripts?.[name];
    if (command === undefined) {
      return [];
    }
    if (pkg.root) {
      return [
        problem(
          `ルートに ${name} を置きません。アプリの package.json に置いてください。`,
          pkg.path,
        ),
      ];
    }
    if (command.trimStart().startsWith(spec.scripts.production_guard)) {
      return [];
    }
    return [problem(`${name} は ${spec.scripts.production_guard} から始めてください。`, pkg.path)];
  });

const packageNames: Check = ({ packages, name }) =>
  packages
    .filter((pkg) => !pkg.root && !(pkg.manifest.name ?? "").startsWith(`@${name}/`))
    .map((pkg) => problem(`パッケージの名前を @${name}/<名前> にしてください。`, pkg.path));

const forbiddenTools: Check = ({ exists, packages, spec }) => {
  const files = spec.forbidden_tools.files
    .filter((path) => exists(path))
    .map((path) => problem("この道具は使いません。Vite+ に置き換えてください。", path));
  const deps = packages.flatMap((pkg) =>
    dependencies(pkg.manifest, spec.dependency_fields)
      .filter(([name]) => spec.forbidden_tools.dependencies.includes(name))
      .map(([name]) => problem(`${name} は使いません。Vite+ に置き換えてください。`, pkg.path)),
  );
  return [...files, ...deps];
};

export const packageChecks: Record<string, Check> = {
  "package-json": packageJson,
  "package-manager": packageManager,
  "node-version": nodeVersion,
  "exact-versions": exactVersions,
  "reserved-script-names": reservedScriptNames,
  "script-names": scriptNames,
  "production-script": productionScript,
  "package-names": packageNames,
  "forbidden-tools": forbiddenTools,
};
