export type EnvSource = Readonly<Record<string, string | undefined>>;

export type EnvFieldBase<T> = {
  readonly required?: boolean;
  readonly default?: T;
  readonly secret?: boolean;
};

export type StringEnvField = EnvFieldBase<string> & {
  readonly type: "string";
  readonly allowEmpty?: boolean;
};

export type NumberEnvField = EnvFieldBase<number> & {
  readonly type: "number";
  readonly integer?: boolean;
  readonly min?: number;
  readonly max?: number;
};

export type BooleanEnvField = EnvFieldBase<boolean> & {
  readonly type: "boolean";
};

export type UrlEnvField = EnvFieldBase<string> & {
  readonly type: "url";
};

export type EnumEnvField<
  T extends readonly [string, ...string[]] = readonly [string, ...string[]],
> = EnvFieldBase<T[number]> & {
  readonly type: "enum";
  readonly values: T;
};

export type EnvFieldSpec =
  | StringEnvField
  | NumberEnvField
  | BooleanEnvField
  | UrlEnvField
  | EnumEnvField;

export type EnvSchema = Readonly<Record<string, EnvFieldSpec>>;

export type ParsedEnv<S extends EnvSchema> = {
  readonly [K in keyof S]: S[K] extends { readonly required: false }
    ? S[K] extends { readonly default: unknown }
      ? S[K] extends StringEnvField
        ? string
        : S[K] extends NumberEnvField
          ? number
          : S[K] extends BooleanEnvField
            ? boolean
            : S[K] extends UrlEnvField
              ? string
              : S[K] extends EnumEnvField<infer V>
                ? V[number]
                : never
      : | (S[K] extends StringEnvField
            ? string
            : S[K] extends NumberEnvField
              ? number
              : S[K] extends BooleanEnvField
                ? boolean
                : S[K] extends UrlEnvField
                  ? string
                  : S[K] extends EnumEnvField<infer V>
                    ? V[number]
                    : never)
        | undefined
    : S[K] extends StringEnvField
      ? string
      : S[K] extends NumberEnvField
        ? number
        : S[K] extends BooleanEnvField
          ? boolean
          : S[K] extends UrlEnvField
            ? string
            : S[K] extends EnumEnvField<infer V>
              ? V[number]
              : never;
};

export type EnvValidationIssue = {
  readonly name: string;
  readonly reason: "missing" | "invalid";
  readonly expected: string;
};

export type EnvResult<S extends EnvSchema> = {
  readonly values: ParsedEnv<S>;
  readonly secrets: ReadonlySet<string>;
  readonly publicValues: Readonly<Record<string, string | number | boolean | undefined>>;
};

type ParseFieldOutcome =
  | { readonly ok: true; readonly value: string | number | boolean }
  | { readonly ok: false; readonly expected: string };

type ResolvedEntry =
  | { readonly ok: true; readonly value: string | number | boolean | undefined }
  | { readonly ok: false; readonly issue: EnvValidationIssue };

function readDefaultEnvSource(): EnvSource {
  const maybeProcess = (globalThis as { process?: { env?: EnvSource } }).process;
  return maybeProcess?.env ?? {};
}

function describeExpected(field: EnvFieldSpec): string {
  if (field.type === "number" && field.integer === true) {
    return "integer";
  }
  if (field.type === "enum") {
    return `enum(${field.values.join("|")})`;
  }
  return field.type;
}

function parseNumberField(raw: string, field: NumberEnvField): ParseFieldOutcome {
  const trimmed = raw.trim();
  if (trimmed === "") {
    return { ok: false, expected: describeExpected(field) };
  }
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed)) {
    return { ok: false, expected: describeExpected(field) };
  }
  if (field.integer === true && !Number.isInteger(parsed)) {
    return { ok: false, expected: "integer" };
  }
  if (field.min !== undefined && parsed < field.min) {
    return { ok: false, expected: `number >= ${field.min}` };
  }
  if (field.max !== undefined && parsed > field.max) {
    return { ok: false, expected: `number <= ${field.max}` };
  }
  return { ok: true, value: parsed };
}

function parseBooleanField(raw: string): ParseFieldOutcome {
  const normalized = raw.trim().toLowerCase();
  if (normalized === "true" || normalized === "1") {
    return { ok: true, value: true };
  }
  if (normalized === "false" || normalized === "0") {
    return { ok: true, value: false };
  }
  return { ok: false, expected: "boolean" };
}

function parseUrlField(raw: string): ParseFieldOutcome {
  const trimmed = raw.trim();
  if (trimmed === "" || !URL.canParse(trimmed)) {
    return { ok: false, expected: "url" };
  }
  return { ok: true, value: trimmed };
}

function parseFieldValue(raw: string, field: EnvFieldSpec): ParseFieldOutcome {
  switch (field.type) {
    case "string":
      return { ok: true, value: raw };
    case "number":
      return parseNumberField(raw, field);
    case "boolean":
      return parseBooleanField(raw);
    case "url":
      return parseUrlField(raw);
    case "enum":
      return field.values.includes(raw)
        ? { ok: true, value: raw }
        : { ok: false, expected: describeExpected(field) };
  }
}

function isMissingRaw(raw: string | undefined, field: EnvFieldSpec): boolean {
  if (raw === undefined) {
    return true;
  }
  if (field.type === "string" && field.allowEmpty === true) {
    return false;
  }
  return raw === "";
}

function resolveEnvEntry(
  name: string,
  field: EnvFieldSpec,
  raw: string | undefined,
): ResolvedEntry {
  if (isMissingRaw(raw, field)) {
    if (field.default !== undefined) {
      return { ok: true, value: field.default };
    }
    if (field.required === false) {
      return { ok: true, value: undefined };
    }
    return {
      ok: false,
      issue: { name, reason: "missing", expected: describeExpected(field) },
    };
  }

  const outcome = parseFieldValue(raw as string, field);
  if (!outcome.ok) {
    return {
      ok: false,
      issue: { name, reason: "invalid", expected: outcome.expected },
    };
  }
  return { ok: true, value: outcome.value };
}

function recordSecret(
  secrets: Set<string>,
  raw: string | undefined,
  parsed: string | number | boolean | undefined,
): void {
  if (raw !== undefined && raw !== "") {
    secrets.add(raw);
  }
  if (parsed !== undefined) {
    const asString = String(parsed);
    if (asString !== "") {
      secrets.add(asString);
    }
  }
}

function formatValidationMessage(issues: readonly EnvValidationIssue[]): string {
  const details = issues.map((issue) =>
    issue.reason === "missing"
      ? `${issue.name} (missing)`
      : `${issue.name} (invalid: expected ${issue.expected})`,
  );
  return `Invalid environment variables: ${details.join(", ")}`;
}

export class EnvValidationError extends Error {
  readonly issues: readonly EnvValidationIssue[];

  constructor(issues: readonly EnvValidationIssue[]) {
    super(formatValidationMessage(issues));
    this.name = "EnvValidationError";
    this.issues = issues;
  }
}

export function parseEnv<const S extends EnvSchema>(
  schema: S,
  source: EnvSource = readDefaultEnvSource(),
): EnvResult<S> {
  const values: Record<string, string | number | boolean | undefined> = {};
  const publicValues: Record<string, string | number | boolean | undefined> = {};
  const secrets = new Set<string>();
  const issues: EnvValidationIssue[] = [];

  for (const [name, field] of Object.entries(schema)) {
    const raw = source[name];
    const resolved = resolveEnvEntry(name, field, raw);
    if (!resolved.ok) {
      issues.push(resolved.issue);
      continue;
    }
    values[name] = resolved.value;
    if (field.secret === true) {
      recordSecret(secrets, raw, resolved.value);
    } else {
      publicValues[name] = resolved.value;
    }
  }

  if (issues.length > 0) {
    throw new EnvValidationError(issues);
  }

  return {
    values: values as ParsedEnv<S>,
    secrets,
    publicValues,
  };
}
