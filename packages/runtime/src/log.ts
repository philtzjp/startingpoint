import { serializeError } from "./error.ts";

export type LogLevel = "debug" | "info" | "warn" | "error";

export type LogAttributes = Readonly<Record<string, unknown>>;

export type LoggerBindings = {
  readonly requestId?: string;
  readonly attributes?: LogAttributes;
};

export type LoggerOptions = {
  readonly serviceName: string;
  readonly serviceVersion?: string;
  readonly deploymentEnvironment?: string;
  readonly requestId?: string;
  readonly attributes?: LogAttributes;
  readonly level?: LogLevel;
  readonly secrets?: Iterable<string>;
  readonly sink?: (line: string) => void;
  readonly now?: () => Date;
};

export type LogRecord = {
  readonly timestamp: string;
  readonly level: LogLevel;
  readonly event: string;
  readonly "service.name": string;
  readonly "service.version"?: string;
  readonly "deployment.environment"?: string;
  readonly "request.id"?: string;
  readonly [key: string]: unknown;
};

export type Logger = {
  readonly level: LogLevel;
  readonly debug: (event: string, attributes?: LogAttributes) => void;
  readonly info: (event: string, attributes?: LogAttributes) => void;
  readonly warn: (event: string, attributes?: LogAttributes) => void;
  readonly error: (event: string, attributes?: LogAttributes) => void;
  readonly child: (bindings: LoggerBindings) => Logger;
};

type SecretMatcher = {
  readonly ordered: readonly string[];
  readonly exact: ReadonlySet<string>;
};

const LEVEL_WEIGHT: Readonly<Record<LogLevel, number>> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
};

const REDACTED = "[REDACTED]";

const RESERVED_KEYS = new Set([
  "timestamp",
  "level",
  "event",
  "service.name",
  "service.version",
  "deployment.environment",
]);

function readEnvLogLevel(): string | undefined {
  const maybeProcess = (
    globalThis as { process?: { env?: Readonly<Record<string, string | undefined>> } }
  ).process;
  return maybeProcess?.env?.["LOG_LEVEL"];
}

export function resolveLogLevel(value?: string): LogLevel {
  const normalized = value?.trim().toLowerCase();
  if (
    normalized === "debug" ||
    normalized === "info" ||
    normalized === "warn" ||
    normalized === "error"
  ) {
    return normalized;
  }
  return "info";
}

function normalizeSecrets(secrets: Iterable<string> | undefined): SecretMatcher {
  if (secrets === undefined) {
    return { ordered: [], exact: new Set<string>() };
  }
  const unique = new Set<string>();
  for (const secret of secrets) {
    if (secret !== "") {
      unique.add(secret);
    }
  }
  const ordered = [...unique].toSorted((a, b) => b.length - a.length);
  return { ordered, exact: unique };
}

function redactString(value: string, matcher: SecretMatcher): string {
  if (matcher.ordered.length === 0) {
    return value;
  }
  let result = value;
  for (const secret of matcher.ordered) {
    if (result.includes(secret)) {
      result = result.replaceAll(secret, REDACTED);
    }
  }
  return result;
}

function redactNumeric(value: number | bigint, matcher: SecretMatcher): string | number {
  const text = String(value);
  if (matcher.exact.has(text)) {
    return REDACTED;
  }
  return typeof value === "bigint" ? text : value;
}

function redactObject(value: object, matcher: SecretMatcher, seen: WeakSet<object>): unknown {
  if (value instanceof Date) {
    return value.toISOString();
  }
  if (value instanceof Error) {
    return redactNode(serializeError(value), matcher, seen);
  }
  if (seen.has(value)) {
    return "[Circular]";
  }
  seen.add(value);

  if (Array.isArray(value)) {
    const items = value.map((item) => redactNode(item, matcher, seen));
    seen.delete(value);
    return items;
  }

  const output: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value)) {
    if (entry === undefined) {
      continue;
    }
    output[redactString(key, matcher)] = redactNode(entry, matcher, seen);
  }
  seen.delete(value);
  return output;
}

function redactSymbolOrFunction(value: unknown, matcher: SecretMatcher): unknown {
  if (typeof value === "symbol") {
    return redactString(value.toString(), matcher);
  }
  if (typeof value === "function") {
    return value.name !== "" ? `[Function: ${value.name}]` : "[Function]";
  }
  return value;
}

function redactPrimitive(value: unknown, matcher: SecretMatcher): unknown {
  if (typeof value === "string") {
    return redactString(value, matcher);
  }
  if (typeof value === "number" || typeof value === "bigint") {
    return redactNumeric(value, matcher);
  }
  return redactSymbolOrFunction(value, matcher);
}

function redactNode(value: unknown, matcher: SecretMatcher, seen: WeakSet<object>): unknown {
  if (value !== null && typeof value === "object") {
    return redactObject(value, matcher, seen);
  }
  return redactPrimitive(value, matcher);
}

export function redactSecrets(value: unknown, secrets: Iterable<string>): unknown {
  const matcher = normalizeSecrets(secrets);
  return redactNode(value, matcher, new WeakSet<object>());
}

function defaultSink(line: string): void {
  console.log(line);
}

function extractRequestId(
  attributes: LogAttributes | undefined,
  fallback: string | undefined,
): string | undefined {
  if (typeof attributes?.["request.id"] === "string") {
    return attributes["request.id"];
  }
  if (typeof attributes?.["requestId"] === "string") {
    return attributes["requestId"];
  }
  return fallback;
}

function buildBaseRecord(
  options: LoggerOptions,
  entryLevel: LogLevel,
  event: string,
  requestId: string | undefined,
  matcher: SecretMatcher,
  now: () => Date,
): Record<string, unknown> {
  const record: Record<string, unknown> = {
    timestamp: now().toISOString(),
    level: entryLevel,
    event: redactString(event, matcher),
    "service.name": options.serviceName,
  };
  if (options.serviceVersion !== undefined) {
    record["service.version"] = options.serviceVersion;
  }
  if (options.deploymentEnvironment !== undefined) {
    record["deployment.environment"] = options.deploymentEnvironment;
  }
  if (requestId !== undefined) {
    record["request.id"] = redactString(requestId, matcher);
  }
  return record;
}

function shouldSkipAttribute(key: string, value: unknown): boolean {
  if (value === undefined || RESERVED_KEYS.has(key) || key === "request.id") {
    return true;
  }
  return key === "requestId" && typeof value === "string";
}

function appendRedactedAttributes(
  record: Record<string, unknown>,
  baseAttributes: LogAttributes | undefined,
  attributes: LogAttributes | undefined,
  matcher: SecretMatcher,
): void {
  if (baseAttributes === undefined && attributes === undefined) {
    return;
  }
  const merged = { ...baseAttributes, ...attributes };
  const seen = new WeakSet<object>();
  for (const [key, value] of Object.entries(merged)) {
    if (shouldSkipAttribute(key, value)) {
      continue;
    }
    record[redactString(key, matcher)] = redactNode(value, matcher, seen);
  }
}

function createLoggerWithMatcher(options: LoggerOptions, matcher: SecretMatcher): Logger {
  const level = options.level ?? resolveLogLevel(readEnvLogLevel());
  const threshold = LEVEL_WEIGHT[level];
  const sink = options.sink ?? defaultSink;
  const now = options.now ?? (() => new Date());

  const emit = (entryLevel: LogLevel, event: string, attributes?: LogAttributes): void => {
    if (LEVEL_WEIGHT[entryLevel] < threshold) {
      return;
    }
    const requestId = extractRequestId(attributes, options.requestId);
    const record = buildBaseRecord(options, entryLevel, event, requestId, matcher, now);
    appendRedactedAttributes(record, options.attributes, attributes, matcher);
    sink(JSON.stringify(record));
  };

  return {
    level,
    debug: (event, attributes) => emit("debug", event, attributes),
    info: (event, attributes) => emit("info", event, attributes),
    warn: (event, attributes) => emit("warn", event, attributes),
    error: (event, attributes) => emit("error", event, attributes),
    child: (bindings) => {
      const mergedAttributes =
        options.attributes !== undefined || bindings.attributes !== undefined
          ? { ...options.attributes, ...bindings.attributes }
          : undefined;
      const nextRequestId = bindings.requestId ?? options.requestId;
      return createLoggerWithMatcher(
        {
          ...options,
          ...(nextRequestId !== undefined ? { requestId: nextRequestId } : {}),
          ...(mergedAttributes !== undefined ? { attributes: mergedAttributes } : {}),
          level,
          sink,
          now,
        },
        matcher,
      );
    },
  };
}

export function createLogger(options: LoggerOptions): Logger {
  return createLoggerWithMatcher(options, normalizeSecrets(options.secrets));
}
