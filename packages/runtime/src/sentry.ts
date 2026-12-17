import {
  captureException,
  consoleLoggingIntegration,
  cronTriggersIntegration,
  flush,
  honoMiddleware,
  instrumentDurableObjectWithSentry,
  metrics,
  serveTunnelIntegration,
  startSpan,
  withScope,
  withSentry,
  wrapMcpServerWithSentry,
} from "@sentry/cloudflare";
import type {
  CloudflareOptions,
  CronTriggerMonitorSettings,
  ExhaustiveDataCollection,
  SeverityLevel,
} from "@sentry/cloudflare";

import {
  createProblemResponse,
  formatErrorMessage,
  isAppError,
  sanitizeErrorMessage,
  toProblemDetails,
} from "./error.ts";
import type { ToProblemDetailsOptions } from "./error.ts";
import type { Logger } from "./log.ts";

export type { CronTriggerMonitorSettings, ExhaustiveDataCollection, SeverityLevel };

export type TracesSampler = NonNullable<CloudflareOptions["tracesSampler"]>;

export type TracesSamplingContext = Parameters<TracesSampler>[0];

export type ConsoleLogLevel = "debug" | "info" | "log" | "warn" | "error";

export type CollectBehavior = ExhaustiveDataCollection["cookies"];

export type DataCollectionOverrides = {
  readonly userInfo?: ExhaustiveDataCollection["userInfo"];
  readonly cookies?: CollectBehavior;
  readonly httpHeaders?:
    | CollectBehavior
    | {
        readonly request?: CollectBehavior;
        readonly response?: CollectBehavior;
      };
  readonly httpBodies?: ExhaustiveDataCollection["httpBodies"];
  readonly urlQueryParams?: ExhaustiveDataCollection["urlQueryParams"];
  readonly graphQL?: {
    readonly document?: boolean;
    readonly variables?: boolean;
  };
  readonly genAI?: {
    readonly inputs?: boolean;
    readonly outputs?: boolean;
  };
  readonly mcp?: {
    readonly inputs?: boolean;
    readonly outputs?: boolean;
  };
  readonly databaseQueryData?: ExhaustiveDataCollection["databaseQueryData"];
  readonly queues?: ExhaustiveDataCollection["queues"];
  readonly stackFrameVariables?: ExhaustiveDataCollection["stackFrameVariables"];
  readonly frameContextLines?: ExhaustiveDataCollection["frameContextLines"];
};

export type SentryEnvLike = {
  readonly SENTRY_DSN?: string | undefined;
  readonly SENTRY_ENVIRONMENT?: string | undefined;
  readonly SENTRY_TRACES_SAMPLE_RATE?: string | undefined;
  readonly CF_VERSION_METADATA?: { readonly id?: string | undefined } | undefined;
};

export type SentryTunnelConfig = {
  readonly allowedDsns: readonly string[];
  readonly path?: string;
  readonly basePath?: string;
};

export type SentryCronConfig = {
  readonly monitorSlug: (cron: string) => string | CronTriggerMonitorSettings | undefined;
};

export type SentryIntegration = ReturnType<typeof consoleLoggingIntegration>;

export type SentryWorkerOptions<Env = SentryEnvLike> = {
  readonly dsn?: (env: Env) => string | undefined;
  readonly environment?: string | ((env: Env) => string | undefined);
  readonly release?: string | ((env: Env) => string | undefined);
  readonly tracesSampleRate?: number;
  readonly tracesSampler?: TracesSampler;
  readonly excludedTracePaths?: readonly string[];
  readonly dataCollection?: DataCollectionOverrides;
  readonly consoleLogLevels?: readonly ConsoleLogLevel[];
  readonly cron?: SentryCronConfig;
  readonly tunnel?: SentryTunnelConfig | ((env: Env) => SentryTunnelConfig | undefined);
  readonly rpcTracePropagationBindings?: readonly (string | RegExp)[];
  readonly queueTracePropagationBindings?: readonly (string | RegExp)[];
  readonly serverName?: string;
  readonly integrations?: (env: Env) => readonly SentryIntegration[];
};

export type CaptureFailureOptions = {
  readonly operation: string;
  readonly level?: SeverityLevel;
  readonly tags?: Readonly<Record<string, string>>;
  readonly extras?: Readonly<Record<string, unknown>>;
};

export type ExecutionContextLike = {
  waitUntil(promise: Promise<unknown>): void;
};

export type HonoContextLike = {
  readonly req: {
    readonly method: string;
    readonly path: string;
    readonly url?: string;
    readonly raw?: Request;
  };
  readonly res?: Response;
  get(key: string): unknown;
  set(key: string, value: unknown): void;
};

export type HonoNext = () => Promise<void>;

export type HonoErrorHandlerOptions = {
  readonly operation?: string;
  readonly logger?: (context: HonoContextLike) => Logger | undefined;
  readonly problemDetails?: (
    error: unknown,
    context: HonoContextLike,
  ) => ToProblemDetailsOptions | undefined;
};

export type HonoResponseMiddlewareOptions = {
  readonly operation?: string;
};

export type QueueMessageLike<Body = unknown> = {
  readonly id?: string;
  readonly body: Body;
  readonly attempts: number;
  ack(): void;
  retry(options?: { delaySeconds?: number }): void;
};

export type QueueBatchLike<Body = unknown> = {
  readonly queue: string;
  readonly messages: readonly QueueMessageLike<Body>[];
};

export type QueueConsumerOptions = {
  readonly maxRetries: number;
  readonly operation?: string;
};

export type McpServerWrapOptions = {
  readonly recordInputs?: boolean;
  readonly recordOutputs?: boolean;
  readonly operation?: string;
};

export type MetricAttributeValue = string | number | boolean;

export type MetricOptions = {
  readonly unit?: string;
  readonly attributes?: Readonly<Record<string, MetricAttributeValue>>;
};

export type AiSpanOptions = {
  readonly model: string;
  readonly system?: string;
  readonly name?: string;
  readonly operation?: string;
  readonly attributes?: Readonly<Record<string, MetricAttributeValue>>;
};

export type AiSpanUsage = {
  readonly inputTokens?: number;
  readonly outputTokens?: number;
  readonly costUsd?: number;
};

export type HealthCheckSpec<Env = unknown> = {
  readonly componentType?: string;
  readonly check: (env: Env) => Promise<void> | void;
};

export type HealthHandlerOptions<Env = unknown> = {
  readonly version?: string;
  readonly description?: string;
  readonly releaseId?: string | ((env: Env) => string | undefined);
  readonly timeoutMs?: number;
  readonly cacheTtlMs?: number;
  readonly checks?: Readonly<Record<string, HealthCheckSpec<Env>>>;
};

export type WorkerHandlerLike<Env = SentryEnvLike, QueueBody = unknown> = {
  fetch?: (request: Request, env: Env, ctx: ExecutionContextLike) => Response | Promise<Response>;
  scheduled?: (
    controller: { readonly cron: string; readonly scheduledTime: number },
    env: Env,
    ctx: ExecutionContextLike,
  ) => void | Promise<void>;
  queue?: (
    batch: QueueBatchLike<QueueBody>,
    env: Env,
    ctx: ExecutionContextLike,
  ) => void | Promise<void>;
  [key: string]: unknown;
};

export const DEFAULT_TRACES_SAMPLE_RATE = 0.05;
export const DEFAULT_CONSOLE_LOG_LEVELS: readonly ConsoleLogLevel[] = ["warn", "error"];
const DEFAULT_EXCLUDED_TRACE_PATHS: readonly string[] = ["/health"];
const DEFAULT_TUNNEL_PATH = "/monitoring";
const DEFAULT_FLUSH_TIMEOUT_MS = 2000;
const DEFAULT_HEALTH_TIMEOUT_MS = 2000;
const SENTRY_ERROR_REPORTED_KEY = "__startingpoint_sentry_error_reported__";
const ORM_PARAMS_STACK_PATTERN = /\r?\nparams:[\s\S]*?(?=\r?\n\s+at\s|$)/;
const HTTP_SPAN_METHOD_PREFIX = /^(?:GET|HEAD|POST|PUT|PATCH|DELETE|OPTIONS)\s+/i;

export const DEFAULT_DATA_COLLECTION = {
  userInfo: false,
  cookies: false,
  httpHeaders: {
    request: false,
    response: false,
  },
  httpBodies: [],
  urlQueryParams: false,
  graphQL: {
    document: false,
    variables: false,
  },
  genAI: {
    inputs: false,
    outputs: false,
  },
  mcp: {
    inputs: false,
    outputs: false,
  },
  databaseQueryData: false,
  queues: false,
  stackFrameVariables: false,
  frameContextLines: 0,
} satisfies ExhaustiveDataCollection;

function logFallback(event: string, error: unknown): void {
  try {
    console.error(
      JSON.stringify({
        level: "error",
        event,
        message: formatErrorMessage(error),
      }),
    );
  } catch {
    return;
  }
}

function nonEmptyString(value: unknown): string | undefined {
  if (typeof value !== "string") {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed === "" ? undefined : trimmed;
}

function resolveHttpHeaders(
  headers: DataCollectionOverrides["httpHeaders"],
): ExhaustiveDataCollection["httpHeaders"] {
  if (headers === undefined) {
    return { ...DEFAULT_DATA_COLLECTION.httpHeaders };
  }
  if (typeof headers === "boolean" || "allow" in headers || "deny" in headers) {
    return headers;
  }
  return {
    request: headers.request ?? DEFAULT_DATA_COLLECTION.httpHeaders.request,
    response: headers.response ?? DEFAULT_DATA_COLLECTION.httpHeaders.response,
  };
}

function resolveIoPair(
  pair: { readonly inputs?: boolean; readonly outputs?: boolean } | undefined,
  defaults: { readonly inputs: boolean; readonly outputs: boolean },
): { inputs: boolean; outputs: boolean } {
  return {
    inputs: pair?.inputs ?? defaults.inputs,
    outputs: pair?.outputs ?? defaults.outputs,
  };
}

export function resolveDataCollection(
  overrides?: DataCollectionOverrides,
): ExhaustiveDataCollection {
  const base = DEFAULT_DATA_COLLECTION;
  const defaults_override = overrides ?? {};
  return {
    userInfo: defaults_override.userInfo ?? base.userInfo,
    cookies: defaults_override.cookies ?? base.cookies,
    httpHeaders: resolveHttpHeaders(defaults_override.httpHeaders),
    httpBodies:
      defaults_override.httpBodies !== undefined
        ? [...defaults_override.httpBodies]
        : [...base.httpBodies],
    urlQueryParams: defaults_override.urlQueryParams ?? base.urlQueryParams,
    graphQL: {
      document: defaults_override.graphQL?.document ?? base.graphQL.document,
      variables: defaults_override.graphQL?.variables ?? base.graphQL.variables,
    },
    genAI: resolveIoPair(defaults_override.genAI, base.genAI),
    mcp: resolveIoPair(defaults_override.mcp, base.mcp),
    databaseQueryData: defaults_override.databaseQueryData ?? base.databaseQueryData,
    queues: defaults_override.queues ?? base.queues,
    stackFrameVariables: defaults_override.stackFrameVariables ?? base.stackFrameVariables,
    frameContextLines: defaults_override.frameContextLines ?? base.frameContextLines,
  };
}

function readEnvDsn<Env>(env: Env, options?: SentryWorkerOptions<Env>): string | undefined {
  try {
    const raw =
      options?.dsn !== undefined
        ? options.dsn(env)
        : typeof (env as SentryEnvLike | undefined)?.SENTRY_DSN === "string"
          ? (env as SentryEnvLike).SENTRY_DSN
          : undefined;
    if (typeof raw !== "string") {
      return undefined;
    }
    const trimmed = raw.trim();
    return trimmed === "" ? undefined : trimmed;
  } catch (error: unknown) {
    logFallback("sentry.dsn.resolve_failed", error);
    return undefined;
  }
}

export function hasSentryDsn<Env>(env: Env, options?: SentryWorkerOptions<Env>): boolean {
  return readEnvDsn(env, options) !== undefined;
}

function resolveTunnelConfig<Env>(
  env: Env,
  options?: SentryWorkerOptions<Env>,
): SentryTunnelConfig | undefined {
  if (options?.tunnel === undefined) {
    return undefined;
  }
  return typeof options.tunnel === "function" ? options.tunnel(env) : options.tunnel;
}

function resolveTunnelIntegration<Env>(
  env: Env,
  options?: SentryWorkerOptions<Env>,
): SentryIntegration | undefined {
  const tunnel_config = resolveTunnelConfig(env, options);
  if (tunnel_config === undefined) {
    return undefined;
  }
  const allowed_dsns = tunnel_config.allowedDsns
    .map((dsn) => dsn.trim())
    .filter((dsn) => dsn !== "");
  if (allowed_dsns.length === 0) {
    logFallback(
      "sentry.tunnel.missing_allowed_dsns",
      "serveTunnelIntegration requires allowedDsns",
    );
    return undefined;
  }
  return serveTunnelIntegration({
    allowedDsns: allowed_dsns,
    ...(tunnel_config.path !== undefined ? { path: tunnel_config.path } : {}),
    ...(tunnel_config.basePath !== undefined ? { basePath: tunnel_config.basePath } : {}),
  }) as SentryIntegration;
}

function clampSampleRate(rate: number): number {
  if (!Number.isFinite(rate)) {
    return DEFAULT_TRACES_SAMPLE_RATE;
  }
  return Math.min(1, Math.max(0, rate));
}

export function resolveTracesSampleRate<Env>(env: Env, options?: SentryWorkerOptions<Env>): number {
  if (options?.tracesSampleRate !== undefined) {
    return clampSampleRate(options.tracesSampleRate);
  }
  const raw_env_rate = nonEmptyString(
    (env as SentryEnvLike | undefined)?.SENTRY_TRACES_SAMPLE_RATE,
  );
  if (raw_env_rate !== undefined) {
    const parsed_rate = Number(raw_env_rate);
    if (Number.isFinite(parsed_rate)) {
      return clampSampleRate(parsed_rate);
    }
  }
  return DEFAULT_TRACES_SAMPLE_RATE;
}

function pathnameFromCandidate(raw: unknown): string | undefined {
  const text = nonEmptyString(raw);
  if (text === undefined) {
    return undefined;
  }
  const without_method = text.replace(HTTP_SPAN_METHOD_PREFIX, "").trim();
  if (without_method.startsWith("http://") || without_method.startsWith("https://")) {
    try {
      return new URL(without_method).pathname;
    } catch {
      return undefined;
    }
  }
  if (!without_method.startsWith("/")) {
    return undefined;
  }
  const query_index = without_method.indexOf("?");
  return query_index === -1 ? without_method : without_method.slice(0, query_index);
}

function extractSampledPathname(sampling_context: TracesSamplingContext): string | undefined {
  const attributes = sampling_context.attributes as Record<string, unknown> | undefined;
  const candidates: unknown[] = [
    attributes?.["url.path"],
    attributes?.["http.target"],
    attributes?.["http.route"],
    attributes?.["url.full"],
    sampling_context.normalizedRequest?.url,
    sampling_context.location?.pathname,
    sampling_context.name,
  ];
  for (const candidate of candidates) {
    const pathname = pathnameFromCandidate(candidate);
    if (pathname !== undefined) {
      return pathname;
    }
  }
  return undefined;
}

function normalizePathPrefix(prefix: string): string {
  const with_leading = prefix.startsWith("/") ? prefix : `/${prefix}`;
  return with_leading.length > 1 && with_leading.endsWith("/")
    ? with_leading.slice(0, -1)
    : with_leading;
}

function isExcludedTracePathname<Env>(
  pathname: string,
  env: Env,
  options?: SentryWorkerOptions<Env>,
): boolean {
  const exact_paths = new Set(options?.excludedTracePaths ?? DEFAULT_EXCLUDED_TRACE_PATHS);
  const tunnel_config = resolveTunnelConfig(env, options);
  if (tunnel_config !== undefined) {
    if (tunnel_config.basePath !== undefined && tunnel_config.basePath.trim() !== "") {
      const prefix = normalizePathPrefix(tunnel_config.basePath.trim());
      if (pathname === prefix || pathname.startsWith(`${prefix}/`)) {
        return true;
      }
    } else {
      exact_paths.add(normalizePathPrefix(tunnel_config.path?.trim() || DEFAULT_TUNNEL_PATH));
    }
  }
  return exact_paths.has(pathname);
}

export function createDefaultTracesSampler<Env>(
  env: Env,
  options?: SentryWorkerOptions<Env>,
): TracesSampler {
  return (sampling_context) => {
    try {
      const pathname = extractSampledPathname(sampling_context);
      if (pathname !== undefined && isExcludedTracePathname(pathname, env, options)) {
        return 0;
      }
      const fallback_rate = resolveTracesSampleRate(env, options);
      return typeof sampling_context.inheritOrSampleWith === "function"
        ? sampling_context.inheritOrSampleWith(fallback_rate)
        : fallback_rate;
    } catch (error: unknown) {
      logFallback("sentry.traces_sampler.failed", error);
      return DEFAULT_TRACES_SAMPLE_RATE;
    }
  };
}

function resolveOptionString<Env>(
  option: string | ((env: Env) => string | undefined) | undefined,
  env: Env,
): string | undefined {
  const raw = typeof option === "function" ? option(env) : option;
  return nonEmptyString(raw);
}

function resolveEnvironment<Env>(env: Env, options?: SentryWorkerOptions<Env>): string {
  const from_option = resolveOptionString(options?.environment, env);
  if (from_option !== undefined) {
    return from_option;
  }
  const from_env = nonEmptyString((env as SentryEnvLike | undefined)?.SENTRY_ENVIRONMENT);
  return from_env ?? "production";
}

function resolveRelease<Env>(env: Env, options?: SentryWorkerOptions<Env>): string | undefined {
  const from_option = resolveOptionString(options?.release, env);
  if (from_option !== undefined) {
    return from_option;
  }
  return nonEmptyString((env as SentryEnvLike | undefined)?.CF_VERSION_METADATA?.id);
}

export function buildCloudflareOptions<Env>(
  env: Env,
  options?: SentryWorkerOptions<Env>,
): CloudflareOptions | undefined {
  try {
    const dsn = readEnvDsn(env, options);
    if (dsn === undefined) {
      return undefined;
    }

    const integrations: SentryIntegration[] = [
      consoleLoggingIntegration({
        levels: [...(options?.consoleLogLevels ?? DEFAULT_CONSOLE_LOG_LEVELS)],
      }),
    ];

    if (options?.cron !== undefined) {
      integrations.push(
        cronTriggersIntegration({
          monitorSlug: options.cron.monitorSlug,
        }) as SentryIntegration,
      );
    }

    const tunnel_integration = resolveTunnelIntegration(env, options);
    if (tunnel_integration !== undefined) {
      integrations.push(tunnel_integration);
    }

    if (options?.integrations !== undefined) {
      integrations.push(...options.integrations(env));
    }

    const release = resolveRelease(env, options);
    const traces_sampler = options?.tracesSampler ?? createDefaultTracesSampler(env, options);
    const cloudflare_options: CloudflareOptions = {
      dsn,
      environment: resolveEnvironment(env, options),
      tracesSampler: traces_sampler,
      dataCollection: resolveDataCollection(options?.dataCollection),
      integrations,
      ...(release !== undefined ? { release } : {}),
      ...(options?.serverName !== undefined ? { serverName: options.serverName } : {}),
      ...(options?.rpcTracePropagationBindings !== undefined
        ? { rpcTracePropagationBindings: [...options.rpcTracePropagationBindings] }
        : {}),
      ...(options?.queueTracePropagationBindings !== undefined
        ? { queueTracePropagationBindings: [...options.queueTracePropagationBindings] }
        : {}),
    };

    return cloudflare_options;
  } catch (error: unknown) {
    logFallback("sentry.options.build_failed", error);
    return undefined;
  }
}

function sanitizeErrorForCapture(error: unknown): unknown {
  if (!(error instanceof Error)) {
    return typeof error === "string" ? sanitizeErrorMessage(error) : error;
  }
  const clean_message = sanitizeErrorMessage(error.message);
  const clean_stack =
    error.stack !== undefined ? error.stack.replace(ORM_PARAMS_STACK_PATTERN, "") : undefined;
  if (clean_message === error.message && clean_stack === error.stack) {
    return error;
  }
  const cloned = new Error(
    clean_message,
    error.cause !== undefined ? { cause: sanitizeErrorForCapture(error.cause) } : undefined,
  );
  cloned.name = error.name;
  if (clean_stack !== undefined) {
    cloned.stack = clean_stack;
  }
  return cloned;
}

export function captureFailure(error: unknown, options: CaptureFailureOptions): void {
  try {
    const sanitized = sanitizeErrorForCapture(error);
    withScope((scope) => {
      scope.setTag("operation", options.operation);
      if (options.level !== undefined) {
        scope.setLevel(options.level);
      }
      if (options.tags !== undefined) {
        for (const [key, value] of Object.entries(options.tags)) {
          scope.setTag(key, value);
        }
      }
      if (options.extras !== undefined) {
        for (const [key, value] of Object.entries(options.extras)) {
          scope.setExtra(key, value);
        }
      }
      captureException(sanitized);
    });
  } catch (capture_error: unknown) {
    logFallback("sentry.capture.failed", capture_error);
  }
}

export function defer(
  ctx: ExecutionContextLike,
  operation: string,
  promise: Promise<unknown>,
): void {
  const tracked = Promise.resolve()
    .then(() => promise)
    .catch(async (error: unknown) => {
      captureFailure(error, { operation });
      try {
        await flush(DEFAULT_FLUSH_TIMEOUT_MS);
      } catch (flush_error: unknown) {
        logFallback("sentry.flush.failed", flush_error);
      }
    });

  try {
    ctx.waitUntil(tracked);
  } catch (wait_error: unknown) {
    logFallback("sentry.defer.failed", wait_error);
  }
}

async function runFailOpen<Result>(
  run_instrumented: () => Promise<Result> | Result,
  run_raw: () => Promise<Result> | Result,
  get_state: () => {
    invoked: boolean;
    completed: boolean;
    failed: boolean;
    result: Result | undefined;
    error: unknown;
  },
  event_name: string,
): Promise<Result> {
  try {
    return await run_instrumented();
  } catch (outer_error: unknown) {
    const state = get_state();
    if (state.failed) {
      throw state.error;
    }
    if (state.completed) {
      logFallback(event_name, outer_error);
      return state.result as Result;
    }
    if (!state.invoked) {
      logFallback(event_name, outer_error);
      return await run_raw();
    }
    throw outer_error;
  }
}

function wrapWorkerMethod<Env, Arg, Result>(
  method_name: "fetch" | "scheduled" | "queue",
  raw_method: (arg: Arg, env: Env, ctx: ExecutionContextLike) => Promise<Result> | Result,
  options: SentryWorkerOptions<Env> | undefined,
): (arg: Arg, env: Env, ctx: ExecutionContextLike) => Promise<Result> {
  return async (arg, env, ctx) => {
    if (!hasSentryDsn(env, options)) {
      return await raw_method(arg, env, ctx);
    }
    const state = {
      invoked: false,
      completed: false,
      failed: false,
      result: undefined as Result | undefined,
      error: undefined as unknown,
    };
    return await runFailOpen(
      async () => {
        const inner = async (
          incoming_arg: Arg,
          resolved_env: Env,
          resolved_ctx: ExecutionContextLike,
        ): Promise<Result> => {
          state.invoked = true;
          try {
            const outcome = await raw_method(incoming_arg, resolved_env, resolved_ctx);
            state.completed = true;
            state.result = outcome;
            return outcome;
          } catch (business_error: unknown) {
            state.failed = true;
            state.error = business_error;
            throw business_error;
          }
        };
        const instrumented = withSentry(
          (resolved_env) => buildCloudflareOptions(resolved_env as Env, options),
          { [method_name]: inner } as unknown as Parameters<typeof withSentry>[1],
        );
        const invoke = (
          instrumented as unknown as Record<
            string,
            (a: Arg, e: Env, c: ExecutionContextLike) => Promise<Result>
          >
        )[method_name];
        return await invoke!(arg, env, ctx);
      },
      () => raw_method(arg, env, ctx),
      () => state,
      `sentry.worker.${method_name}_failed`,
    );
  };
}

export function wrapWorker<
  Env = SentryEnvLike,
  QueueBody = unknown,
  T extends WorkerHandlerLike<Env, QueueBody> = WorkerHandlerLike<Env, QueueBody>,
>(handler: T, options?: SentryWorkerOptions<Env>): T {
  const wrapped: WorkerHandlerLike<Env, QueueBody> = { ...handler };
  if (typeof handler.fetch === "function") {
    wrapped.fetch = wrapWorkerMethod("fetch", handler.fetch.bind(handler), options);
  }
  if (typeof handler.scheduled === "function") {
    wrapped.scheduled = wrapWorkerMethod("scheduled", handler.scheduled.bind(handler), options);
  }
  if (typeof handler.queue === "function") {
    wrapped.queue = wrapWorkerMethod("queue", handler.queue.bind(handler), options);
  }
  return wrapped as T;
}

export function wrapDurableObject<
  C extends new (state: never, env: never) => object,
  Env = C extends new (state: never, env: infer E) => object ? E : SentryEnvLike,
>(DurableObjectClass: C, options?: SentryWorkerOptions<Env>): C {
  let cached_instrumented: C | undefined;

  return new Proxy(DurableObjectClass, {
    construct(target, args, new_target) {
      const env = args[1] as Env;
      if (!hasSentryDsn(env, options)) {
        return Reflect.construct(target, args, new_target) as object;
      }
      try {
        cached_instrumented ??= instrumentDurableObjectWithSentry(
          (resolved_env) => buildCloudflareOptions(resolved_env as Env, options) ?? {},
          target as unknown as Parameters<typeof instrumentDurableObjectWithSentry>[1],
        ) as unknown as C;
        return Reflect.construct(cached_instrumented, args, new_target) as object;
      } catch (error: unknown) {
        logFallback("sentry.durable_object.wrap_failed", error);
        return Reflect.construct(target, args, new_target) as object;
      }
    },
  });
}

function readErrorStatus(error: unknown): number {
  if (isAppError(error)) {
    return error.status;
  }
  if (typeof error === "object" && error !== null && "status" in error) {
    const candidate = (error as { status?: unknown }).status;
    if (typeof candidate === "number" && candidate >= 100 && candidate <= 599) {
      return candidate;
    }
  }
  return 500;
}

function markContextReportedAndReadRequestId(context: HonoContextLike): string | undefined {
  try {
    const raw_request_id = context.get("requestId");
    context.set(SENTRY_ERROR_REPORTED_KEY, true);
    return nonEmptyString(raw_request_id);
  } catch (context_error: unknown) {
    logFallback("sentry.hono.context_failed", context_error);
    return undefined;
  }
}

function logUnhandledHonoError(
  options: HonoErrorHandlerOptions,
  context: HonoContextLike,
  status: number,
  request_id: string | undefined,
  error: unknown,
): void {
  try {
    const logger = options.logger?.(context);
    logger?.error("http.unhandled_error", {
      method: context.req.method,
      route: context.req.path,
      status,
      ...(request_id !== undefined ? { requestId: request_id } : {}),
      error,
    });
  } catch (log_error: unknown) {
    logFallback("sentry.hono.log_failed", log_error);
  }
}

function resolveExtraProblemDetails(
  options: HonoErrorHandlerOptions,
  error: unknown,
  context: HonoContextLike,
): ToProblemDetailsOptions | undefined {
  try {
    return options.problemDetails?.(error, context);
  } catch (problem_error: unknown) {
    logFallback("sentry.hono.problem_details_failed", problem_error);
    return undefined;
  }
}

export function honoSentryErrorHandler(
  options: HonoErrorHandlerOptions = {},
): (error: unknown, context: HonoContextLike) => Response {
  const operation = options.operation ?? "http";
  return (error, context) => {
    const status = readErrorStatus(error);
    const request_id = markContextReportedAndReadRequestId(context);
    if (status >= 500) {
      captureFailure(error, {
        operation,
        tags: {
          method: context.req.method,
          route: context.req.path,
          status: String(status),
        },
      });
      logUnhandledHonoError(options, context, status, request_id, error);
    }
    const extra_problem = resolveExtraProblemDetails(options, error, context);
    const problem = toProblemDetails(error, {
      status,
      ...(request_id !== undefined ? { requestId: request_id } : {}),
      ...extra_problem,
    });
    return createProblemResponse(problem);
  };
}

export function honoSentryResponseMiddleware(
  options: HonoResponseMiddlewareOptions = {},
): (context: HonoContextLike, next: HonoNext) => Promise<void> {
  const operation = options.operation ?? "http";
  return async (context, next) => {
    await next();
    try {
      const response = context.res;
      if (response === undefined || response.status < 500) {
        return;
      }
      if (context.get(SENTRY_ERROR_REPORTED_KEY) === true) {
        return;
      }
      context.set(SENTRY_ERROR_REPORTED_KEY, true);
      captureFailure(
        new Error(`HTTP ${response.status} response on ${context.req.method} ${context.req.path}`),
        {
          operation,
          tags: {
            method: context.req.method,
            route: context.req.path,
            status: String(response.status),
          },
        },
      );
    } catch (middleware_error: unknown) {
      logFallback("sentry.hono.response_middleware_failed", middleware_error);
    }
  };
}

export function honoSentryMiddleware(
  app: Parameters<typeof honoMiddleware>[0],
  options: HonoResponseMiddlewareOptions = {},
): (context: HonoContextLike, next: HonoNext) => Promise<Response | void> {
  const response_middleware = honoSentryResponseMiddleware(options);
  let sdk_middleware:
    | ((context: HonoContextLike, next: HonoNext) => Promise<Response | void>)
    | undefined;
  try {
    sdk_middleware = honoMiddleware(app) as unknown as (
      context: HonoContextLike,
      next: HonoNext,
    ) => Promise<Response | void>;
  } catch (init_error: unknown) {
    logFallback("sentry.hono.middleware_init_failed", init_error);
  }

  return async (context, next) => {
    let next_invoked = false;
    let next_completed = false;
    let next_failed = false;
    let next_error: unknown;

    const run_downstream = async (): Promise<void> => {
      next_invoked = true;
      try {
        await response_middleware(context, next);
        next_completed = true;
      } catch (error: unknown) {
        next_failed = true;
        next_error = error;
        throw error;
      }
    };

    if (sdk_middleware === undefined) {
      await run_downstream();
      return;
    }

    try {
      return await sdk_middleware(context, run_downstream);
    } catch (outer_error: unknown) {
      if (next_failed) {
        throw next_error;
      }
      if (next_completed) {
        logFallback("sentry.hono.middleware_failed", outer_error);
        return;
      }
      if (!next_invoked) {
        logFallback("sentry.hono.middleware_failed", outer_error);
        await run_downstream();
        return;
      }
      throw outer_error;
    }
  };
}

export function createLibraryErrorReporter(
  operation: string,
): (error: unknown, status?: number, tags?: Readonly<Record<string, string>>) => void {
  return (error, status, tags) => {
    const resolved_status = status ?? readErrorStatus(error);
    if (resolved_status < 500) {
      return;
    }
    captureFailure(error, {
      operation,
      tags: {
        status: String(resolved_status),
        ...tags,
      },
    });
  };
}

export function wrapQueueConsumer<Env = SentryEnvLike, Body = unknown>(
  handler: (
    message: QueueMessageLike<Body>,
    env: Env,
    ctx: ExecutionContextLike,
  ) => Promise<void> | void,
  options: QueueConsumerOptions,
): (batch: QueueBatchLike<Body>, env: Env, ctx: ExecutionContextLike) => Promise<void> {
  const operation = options.operation ?? "queue";
  return async (batch, env, ctx) => {
    for (const message of batch.messages) {
      try {
        await handler(message, env, ctx);
        message.ack();
      } catch (error: unknown) {
        const is_final = message.attempts > options.maxRetries;
        captureFailure(error, {
          operation,
          level: is_final ? "fatal" : "error",
          tags: {
            queue: batch.queue,
            attempt: String(message.attempts),
            final_attempt: String(is_final),
          },
        });
        message.retry();
      }
    }
  };
}

function wrapToolCallback(
  tool_name: string,
  callback: (...args: unknown[]) => unknown,
  operation: string,
): (...args: unknown[]) => unknown {
  return (...args: unknown[]) => {
    const outcome = callback(...args);
    if (outcome !== null && typeof outcome === "object" && "then" in outcome) {
      return Promise.resolve(outcome).then((resolved) => {
        if (
          resolved !== null &&
          typeof resolved === "object" &&
          "isError" in resolved &&
          (resolved as { isError?: unknown }).isError === true
        ) {
          captureFailure(new Error(`MCP tool returned isError: ${tool_name}`), {
            operation,
            tags: { mcp_tool: tool_name },
          });
        }
        return resolved;
      });
    }
    if (
      outcome !== null &&
      typeof outcome === "object" &&
      "isError" in outcome &&
      (outcome as { isError?: unknown }).isError === true
    ) {
      captureFailure(new Error(`MCP tool returned isError: ${tool_name}`), {
        operation,
        tags: { mcp_tool: tool_name },
      });
    }
    return outcome;
  };
}

function patchMcpToolRegistration<S extends object>(server: S, operation: string): void {
  const target = server as Record<string, unknown>;
  for (const method_name of ["registerTool", "tool"]) {
    const original = target[method_name];
    if (typeof original !== "function") {
      continue;
    }
    target[method_name] = (...args: unknown[]) => {
      const tool_name = typeof args[0] === "string" ? args[0] : "unknown";
      const last_index = args.length - 1;
      const last_arg = args[last_index];
      if (typeof last_arg === "function") {
        const patched_args = [...args];
        patched_args[last_index] = wrapToolCallback(
          tool_name,
          last_arg as (...call_args: unknown[]) => unknown,
          operation,
        );
        return (original as (...call_args: unknown[]) => unknown).apply(server, patched_args);
      }
      return (original as (...call_args: unknown[]) => unknown).apply(server, args);
    };
  }
}

export function wrapMcpServer<S extends object>(server: S, options: McpServerWrapOptions = {}): S {
  const operation = options.operation ?? "mcp.tool";
  let wrapped = server;
  try {
    wrapped = wrapMcpServerWithSentry(server, {
      recordInputs: options.recordInputs ?? false,
      recordOutputs: options.recordOutputs ?? false,
    });
  } catch (error: unknown) {
    logFallback("sentry.mcp.wrap_failed", error);
  }
  try {
    patchMcpToolRegistration(wrapped, operation);
  } catch (error: unknown) {
    logFallback("sentry.mcp.patch_tools_failed", error);
  }
  return wrapped;
}

export function countMetric(name: string, value = 1, options?: MetricOptions): void {
  try {
    metrics.count(name, value, options as Parameters<typeof metrics.count>[2]);
  } catch (error: unknown) {
    logFallback("sentry.metric.count_failed", error);
  }
}

export function gaugeMetric(name: string, value: number, options?: MetricOptions): void {
  try {
    metrics.gauge(name, value, options as Parameters<typeof metrics.gauge>[2]);
  } catch (error: unknown) {
    logFallback("sentry.metric.gauge_failed", error);
  }
}

export function distributionMetric(name: string, value: number, options?: MetricOptions): void {
  try {
    metrics.distribution(name, value, options as Parameters<typeof metrics.distribution>[2]);
  } catch (error: unknown) {
    logFallback("sentry.metric.distribution_failed", error);
  }
}

export async function withAiSpan<T>(
  options: AiSpanOptions,
  fn: (recordUsage: (usage: AiSpanUsage) => void) => Promise<T> | T,
): Promise<T> {
  const attributes: Record<string, MetricAttributeValue> = {
    "gen_ai.request.model": options.model,
    ...(options.system !== undefined ? { "gen_ai.system": options.system } : {}),
    ...options.attributes,
  };

  let invoked = false;
  let completed = false;
  let failed = false;
  let result: T | undefined;
  let business_error: unknown;

  const noop_record = (): void => undefined;

  try {
    return await startSpan(
      {
        name: options.name ?? `chat ${options.model}`,
        op: options.operation ?? "gen_ai.chat",
        attributes,
      },
      async (span) => {
        invoked = true;
        const record_usage = (usage: AiSpanUsage): void => {
          try {
            if (usage.inputTokens !== undefined) {
              span.setAttribute("gen_ai.usage.input_tokens", usage.inputTokens);
            }
            if (usage.outputTokens !== undefined) {
              span.setAttribute("gen_ai.usage.output_tokens", usage.outputTokens);
            }
            if (usage.costUsd !== undefined) {
              span.setAttribute("gen_ai.usage.cost", usage.costUsd);
            }
          } catch (attr_error: unknown) {
            logFallback("sentry.ai_span.attribute_failed", attr_error);
          }
        };
        try {
          const outcome = await fn(record_usage);
          completed = true;
          result = outcome;
          return outcome;
        } catch (error: unknown) {
          failed = true;
          business_error = error;
          throw error;
        }
      },
    );
  } catch (outer_error: unknown) {
    if (failed) {
      throw business_error;
    }
    if (completed) {
      logFallback("sentry.ai_span.failed", outer_error);
      return result as T;
    }
    if (!invoked) {
      logFallback("sentry.ai_span.failed", outer_error);
      return await fn(noop_record);
    }
    throw outer_error;
  }
}

async function runCheckWithTimeout<Env>(
  spec: HealthCheckSpec<Env>,
  env: Env,
  timeout_ms: number,
): Promise<{ readonly status: "pass" | "fail"; readonly duration_ms: number }> {
  const started_at = Date.now();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      Promise.resolve().then(() => spec.check(env)),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("health check timeout")), timeout_ms);
      }),
    ]);
    return { status: "pass", duration_ms: Date.now() - started_at };
  } catch {
    return { status: "fail", duration_ms: Date.now() - started_at };
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
  }
}

function makeHealthResponse(body: string, status: 200 | 503): Response {
  return new Response(body, {
    status,
    headers: {
      "content-type": "application/health+json; charset=utf-8",
      "cache-control": "no-store",
    },
  });
}

async function evaluateHealthChecks<Env>(
  checks: Readonly<Record<string, HealthCheckSpec<Env>>> | undefined,
  env: Env,
  timeout_ms: number,
): Promise<{
  readonly all_pass: boolean;
  readonly entries_count: number;
  readonly checks_output: Record<
    string,
    readonly {
      readonly componentType?: string;
      readonly status: "pass" | "fail";
      readonly observedValue: number;
      readonly observedUnit: "ms";
    }[]
  >;
}> {
  const entries = Object.entries(checks ?? {});
  const results = await Promise.all(
    entries.map(async ([name, spec]) => ({
      name,
      spec,
      outcome: await runCheckWithTimeout(spec, env, timeout_ms),
    })),
  );
  const checks_output: Record<
    string,
    readonly {
      readonly componentType?: string;
      readonly status: "pass" | "fail";
      readonly observedValue: number;
      readonly observedUnit: "ms";
    }[]
  > = {};
  let all_pass = true;
  for (const item of results) {
    if (item.outcome.status !== "pass") {
      all_pass = false;
    }
    checks_output[item.name] = [
      {
        ...(item.spec.componentType !== undefined
          ? { componentType: item.spec.componentType }
          : {}),
        status: item.outcome.status,
        observedValue: item.outcome.duration_ms,
        observedUnit: "ms",
      },
    ];
  }
  return { all_pass, entries_count: entries.length, checks_output };
}

function serializeHealthBody(
  all_pass: boolean,
  version: string,
  description: string | undefined,
  release_id: string | undefined,
  entries_count: number,
  checks_output: Record<string, unknown>,
): string {
  return JSON.stringify({
    status: all_pass ? "pass" : "fail",
    version,
    ...(description !== undefined ? { description } : {}),
    ...(release_id !== undefined ? { releaseId: release_id } : {}),
    ...(entries_count > 0 ? { checks: checks_output } : {}),
  });
}

export function createHealthHandler<Env = unknown>(
  options: HealthHandlerOptions<Env> = {},
): (env: Env) => Promise<Response> {
  const version = options.version ?? "1";
  const timeout_ms = options.timeoutMs ?? DEFAULT_HEALTH_TIMEOUT_MS;
  const cache_ttl_ms = options.cacheTtlMs ?? 0;
  let cached: { readonly body: string; readonly expires_at: number } | undefined;

  return async (env) => {
    const now = Date.now();
    if (cache_ttl_ms > 0 && cached !== undefined && now < cached.expires_at) {
      return makeHealthResponse(cached.body, 200);
    }
    const { all_pass, entries_count, checks_output } = await evaluateHealthChecks(
      options.checks,
      env,
      timeout_ms,
    );
    const body = serializeHealthBody(
      all_pass,
      version,
      options.description,
      resolveOptionString(options.releaseId, env),
      entries_count,
      checks_output,
    );
    if (all_pass && cache_ttl_ms > 0) {
      cached = { body, expires_at: now + cache_ttl_ms };
    }
    return makeHealthResponse(body, all_pass ? 200 : 503);
  };
}
