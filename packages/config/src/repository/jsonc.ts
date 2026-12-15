const COMMENTS = /("(?:[^"\\]|\\.)*")|\/\/[^\n]*|\/\*[\s\S]*?\*\//g;
const TRAILING_COMMAS = /("(?:[^"\\]|\\.)*")|,(\s*[}\]])/g;

export function parseJsonc(source: string): unknown {
  const stripped = source
    .replace(COMMENTS, (_match, quoted: string | undefined) => quoted ?? "")
    .replace(
      TRAILING_COMMAS,
      (_match, quoted: string | undefined, closing: string | undefined) => quoted ?? closing ?? "",
    );
  try {
    return JSON.parse(stripped) as unknown;
  } catch {
    return undefined;
  }
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
