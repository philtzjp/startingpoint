import type { Context } from "../context.ts";
import { problem } from "../finding.ts";
import type { Check, Problem } from "../finding.ts";
import { matchesAny } from "../glob.ts";

function headings(text: string): string[] {
  let fenced = false;
  return text.split("\n").flatMap((line) => {
    if (/^\s*(?:```|~~~)/.test(line)) {
      fenced = !fenced;
      return [];
    }
    return !fenced && /^#{1,6}\s/.test(line) ? [line.trim()] : [];
  });
}

function sectionProblems(text: string, sections: string[]): Problem[] {
  const found = headings(text);
  const lines = new Set(found);
  const missing = sections
    .filter((section) => !lines.has(section))
    .map((section) => problem(`「${section}」の節がありません。`, "AGENTS.md"));
  if (missing.length > 0) {
    return missing;
  }
  const first = found.filter((line) => line.startsWith("## ")).slice(0, sections.length);
  if (first.join("\n") !== sections.join("\n")) {
    return [problem(`最初の節を ${sections.join("、")} の順にしてください。`, "AGENTS.md")];
  }
  return [];
}

const agentsMd: Check = ({ read, spec }) => {
  const text = read("AGENTS.md");
  if (text === undefined) {
    return [problem("AGENTS.md がありません。START.md の 5 の案内を置いてください。")];
  }
  const problems: Problem[] = [];
  if (!text.includes(spec.agents_md.pointer)) {
    problems.push(problem(`START.md の案内 ${spec.agents_md.pointer} がありません。`, "AGENTS.md"));
  }
  problems.push(...sectionProblems(text, spec.agents_md.sections));
  if (headings(text).some((line) => line.startsWith("# "))) {
    problems.push(problem("# の見出しを使わず、節は ## にしてください。", "AGENTS.md"));
  }
  for (const { phrase, reason } of spec.agents_md.forbidden_phrases) {
    if (text.includes(phrase)) {
      problems.push(problem(`「${phrase}」を消してください。${reason}`, "AGENTS.md"));
    }
  }
  const line_count = text.trimEnd().split("\n").length;
  if (line_count > spec.agents_md.max_lines) {
    problems.push(
      problem(
        `${line_count} 行あります。${spec.agents_md.max_lines} 行までにし、記録は Git の履歴と PR に、仕様はコードに置いてください。`,
        "AGENTS.md",
      ),
    );
  }
  return problems;
};

const claudeMd: Check = ({ files }) =>
  files
    .filter((path) => path === "CLAUDE.md" || path.endsWith("/CLAUDE.md"))
    .map((path) => problem("CLAUDE.md を消し、中身を AGENTS.md に移してください。", path));

const readme: Check = ({ exists, settings }) => {
  if (settings.visibility === "public" && !exists("README.md")) {
    return [problem("public のリポジトリには README.md を置いてください。")];
  }
  if (settings.visibility === "private" && exists("README.md")) {
    return [
      problem(
        "private のリポジトリに README.md を置きません。必要なことは AGENTS.md かコードに書いてください。",
        "README.md",
      ),
    ];
  }
  return [];
};

const license: Check = ({ exists, settings, spec }) => {
  if (settings.visibility !== "public" || spec.license_files.some((path) => exists(path))) {
    return [];
  }
  return [problem("public のリポジトリには LICENSE を置いてください。")];
};

const gitignoreSkills: Check = ({ read, spec }) => {
  const lines = new Set((read(".gitignore") ?? "").split("\n").map((line) => line.trim()));
  return spec.gitignore_skills
    .filter((choices) => !choices.some((choice) => lines.has(choice)))
    .map((choices) => problem(`${choices[0] ?? ""} を無視する行がありません。`, ".gitignore"));
};

function isMarkdown(path: string): boolean {
  return path.toLowerCase().endsWith(".md");
}

function isClaudeMd(path: string): boolean {
  return path === "CLAUDE.md" || path.endsWith("/CLAUDE.md");
}

const markdownFiles: Check = ({ files, spec }: Context) =>
  files
    .filter((path) => isMarkdown(path) && !isClaudeMd(path))
    .filter((path) => !matchesAny(path, spec.markdown_files.allowed))
    .map((path) =>
      problem(
        "Markdown の文書を増やしません。仕様はコードとテストに、規約は AGENTS.md に書きます。",
        path,
      ),
    );

export const documentChecks: Record<string, Check> = {
  "agents-md": agentsMd,
  "claude-md": claudeMd,
  readme,
  license,
  "gitignore-skills": gitignoreSkills,
  "markdown-files": markdownFiles,
};
