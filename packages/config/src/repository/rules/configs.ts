import type { Context } from "../context.ts";
import { problem } from "../finding.ts";
import type { Check, Problem } from "../finding.ts";

const EXTENDS = /"extends"\s*:\s*(\[[^\]]*\]|"[^"]*")/;

function extendsValues(text: string): string[] {
  const value = EXTENDS.exec(text)?.[1] ?? "";
  return [...value.matchAll(/"([^"]*)"/g)].flatMap((match) => match[1] ?? []);
}

function isRequired(context: Context, requiredIn: string[]): boolean {
  return requiredIn.includes(context.settings.category);
}

const viteConfig: Check = (context) => {
  const { file, module, calls, required_in } = context.spec.configs.vite;
  const text = context.read(file);
  if (text === undefined) {
    return isRequired(context, required_in) ? [problem(`${file} がありません。`)] : [];
  }
  if (text.includes(`"${module}"`) && calls.some((call) => text.includes(call))) {
    return [];
  }
  return [problem(`${module} の defineConfig() を使ってください。`, file)];
};

const tsconfig: Check = (context) => {
  const { file, required_in, forbidden_directory } = context.spec.configs.tsconfig;
  const expected = context.spec.configs.tsconfig.extends;
  const problems: Problem[] = [];
  const text = context.read(file);
  if (text === undefined && isRequired(context, required_in)) {
    problems.push(problem(`${file} がありません。`));
  }
  if (text !== undefined && !extendsValues(text).some((value) => expected.includes(value))) {
    problems.push(problem(`extends を "${expected[0] ?? ""}" にしてください。`, file));
  }
  if (context.files.some((path) => path.startsWith(`${forbidden_directory}/`))) {
    problems.push(
      problem(
        `${forbidden_directory} を消し、@startingpoint/config/tsconfig を継承してください。`,
        forbidden_directory,
      ),
    );
  }
  return problems;
};

const fallowConfig: Check = (context) => {
  const { files, required_in } = context.spec.configs.fallow;
  const expected = context.spec.configs.fallow.extends;
  const file = files.find((path) => context.exists(path));
  if (file === undefined) {
    return isRequired(context, required_in) ? [problem(`${files[0] ?? ""} がありません。`)] : [];
  }
  if (extendsValues(context.read(file) ?? "").some((value) => expected.includes(value))) {
    return [];
  }
  return [problem(`extends を "${expected[1] ?? ""}" にしてください。`, file)];
};

export const configChecks: Record<string, Check> = {
  "vite-config": viteConfig,
  tsconfig,
  "fallow-config": fallowConfig,
};
