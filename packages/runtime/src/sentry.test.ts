import { afterEach, describe, expect, it, vi } from "vite-plus/test";

const sentry_mocks = vi.hoisted(() => {
  const set_tag = vi.fn();
  const set_level = vi.fn();
  const set_extra = vi.fn();
  const set_attribute = vi.fn();
  return {
    set_tag,
    set_level,
    set_extra,
    set_attribute,
    captureException: vi.fn(),
    consoleLoggingIntegration: vi.fn((options?: unknown) => ({ name: "ConsoleLogs", options })),
    cronTriggersIntegration: vi.fn((options?: unknown) => ({ name: "CronTriggers", options })),
    flush: vi.fn(async () => true),
    honoMiddleware: vi.fn(
      () =>
        async (_context: unknown, next: () => Promise<void>): Promise<void> => {
          await next();
        },
    ),
    instrumentDurableObjectWithSentry: vi.fn(
      (_cb: unknown, cls: new (...args: unknown[]) => object) => cls,
    ),
    metrics: {
      count: vi.fn(),
      gauge: vi.fn(),
      distribution: vi.fn(),
    },
    serveTunnelIntegration: vi.fn((options?: unknown) => ({ name: "ServeTunnel", options })),
    startSpan: vi.fn(
      async (
        _options: unknown,
        callback: (span: { setAttribute: typeof set_attribute }) => unknown,
      ) => await callback({ setAttribute: set_attribute }),
    ),
    withScope: vi.fn(
      (
        callback: (scope: {
          setTag: typeof set_tag;
          setLevel: typeof set_level;
          setExtra: typeof set_extra;
        }) => void,
      ) => {
        callback({ setTag: set_tag, setLevel: set_level, setExtra: set_extra });
      },
    ),
    withSentry: vi.fn(
      (options_cb: (env: unknown) => unknown, handler: Record<string, unknown>) => ({
        ...handler,
        fetch:
          typeof handler["fetch"] === "function"
            ? async (request: Request, env: unknown, ctx: unknown) => {
                options_cb(env);
                return await (handler["fetch"] as (r: Request, e: unknown, c: unknown) => unknown)(
                  request,
                  env,
                  ctx,
                );
              }
            : undefined,
        scheduled:
          typeof handler["scheduled"] === "function"
            ? async (controller: unknown, env: unknown, ctx: unknown) => {
                options_cb(env);
                return await (
                  handler["scheduled"] as (ctrl: unknown, e: unknown, c: unknown) => unknown
                )(controller, env, ctx);
              }
            : undefined,
        queue:
          typeof handler["queue"] === "function"
            ? async (batch: unknown, env: unknown, ctx: unknown) => {
                options_cb(env);
                return await (handler["queue"] as (b: unknown, e: unknown, c: unknown) => unknown)(
                  batch,
                  env,
                  ctx,
                );
              }
            : undefined,
      }),
    ),
    wrapMcpServerWithSentry: vi.fn((server: object) => server),
  };
});

vi.mock("@sentry/cloudflare", () => ({
  captureException: sentry_mocks.captureException,
  consoleLoggingIntegration: sentry_mocks.consoleLoggingIntegration,
  cronTriggersIntegration: sentry_mocks.cronTriggersIntegration,
  flush: sentry_mocks.flush,
  honoMiddleware: sentry_mocks.honoMiddleware,
  instrumentDurableObjectWithSentry: sentry_mocks.instrumentDurableObjectWithSentry,
  metrics: sentry_mocks.metrics,
  serveTunnelIntegration: sentry_mocks.serveTunnelIntegration,
  startSpan: sentry_mocks.startSpan,
  withScope: sentry_mocks.withScope,
  withSentry: sentry_mocks.withSentry,
  wrapMcpServerWithSentry: sentry_mocks.wrapMcpServerWithSentry,
}));

import { AppError } from "./error.ts";
import {
  buildCloudflareOptions,
  captureFailure,
  countMetric,
  createDefaultTracesSampler,
  createHealthHandler,
  createLibraryErrorReporter,
  DEFAULT_CONSOLE_LOG_LEVELS,
  DEFAULT_DATA_COLLECTION,
  DEFAULT_TRACES_SAMPLE_RATE,
  defer,
  distributionMetric,
  gaugeMetric,
  honoSentryErrorHandler,
  honoSentryMiddleware,
  honoSentryResponseMiddleware,
  resolveDataCollection,
  resolveTracesSampleRate,
  withAiSpan,
  wrapDurableObject,
  wrapMcpServer,
  wrapQueueConsumer,
  wrapWorker,
} from "./sentry.ts";
import type { HonoContextLike, TracesSamplingContext } from "./sentry.ts";

function makeHonoContext(method: string, path: string, response_status = 200): HonoContextLike {
  const store = new Map<string, unknown>([["requestId", "req-test-1"]]);
  return {
    req: { method, path },
    res: new Response("ok", { status: response_status }),
    get: (key) => store.get(key),
    set: (key, value) => {
      store.set(key, value);
    },
  };
}

afterEach(() => {
  vi.clearAllMocks();
});

describe("dataCollection and options", () => {
  it("defaults all dataCollection flags to closed and merges explicit overrides", () => {
    expect(DEFAULT_DATA_COLLECTION).toEqual({
      userInfo: false,
      cookies: false,
      httpHeaders: { request: false, response: false },
      httpBodies: [],
      urlQueryParams: false,
      graphQL: { document: false, variables: false },
      genAI: { inputs: false, outputs: false },
      mcp: { inputs: false, outputs: false },
      databaseQueryData: false,
      queues: false,
      stackFrameVariables: false,
      frameContextLines: 0,
    });

    const overridden = resolveDataCollection({ mcp: { inputs: true } });
    expect(overridden.mcp).toEqual({ inputs: true, outputs: false });
    expect(overridden.userInfo).toBe(false);
    expect(overridden.databaseQueryData).toBe(false);
  });

  it("returns undefined when SENTRY_DSN is absent and wires consoleLogging, cron, release, and tunnel allowedDsns when present", () => {
    expect(buildCloudflareOptions({})).toBeUndefined();
    expect(buildCloudflareOptions({ SENTRY_DSN: "   " })).toBeUndefined();

    const error_spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      const no_allowed = buildCloudflareOptions(
        { SENTRY_DSN: "https://key@o1.ingest.us.sentry.io/1" },
        { tunnel: { allowedDsns: [] } },
      );
      expect(no_allowed).toBeDefined();
      expect(sentry_mocks.serveTunnelIntegration).not.toHaveBeenCalled();

      const configured = buildCloudflareOptions(
        {
          SENTRY_DSN: "https://key@o1.ingest.us.sentry.io/1",
          SENTRY_ENVIRONMENT: "production",
          CF_VERSION_METADATA: { id: "ver-123" },
        },
        {
          cron: { monitorSlug: () => "daily-job" },
          tunnel: { allowedDsns: ["https://browser@o1.ingest.us.sentry.io/2"] },
          rpcTracePropagationBindings: ["DO_BINDING"],
        },
      );

      expect(configured?.dsn).toBe("https://key@o1.ingest.us.sentry.io/1");
      expect(configured?.release).toBe("ver-123");
      expect(configured?.environment).toBe("production");
      expect(configured?.dataCollection).toEqual(DEFAULT_DATA_COLLECTION);
      expect(configured?.rpcTracePropagationBindings).toEqual(["DO_BINDING"]);
      expect(sentry_mocks.consoleLoggingIntegration).toHaveBeenCalledWith({
        levels: ["warn", "error"],
      });
      expect(DEFAULT_CONSOLE_LOG_LEVELS).toEqual(["warn", "error"]);
      expect(sentry_mocks.cronTriggersIntegration).toHaveBeenCalled();
      expect(sentry_mocks.serveTunnelIntegration).toHaveBeenCalledWith({
        allowedDsns: ["https://browser@o1.ingest.us.sentry.io/2"],
      });
    } finally {
      error_spy.mockRestore();
    }
  });

  it("drops /health and tunnel spans to 0 while sampling regular spans at 0.05 or SENTRY_TRACES_SAMPLE_RATE", () => {
    const make_sampling_context = (
      name: string,
      attributes: Record<string, unknown> = {},
      inherited?: number,
    ): TracesSamplingContext => ({
      name,
      attributes,
      inheritOrSampleWith: (fallback_rate: number) => inherited ?? fallback_rate,
    });

    expect(DEFAULT_TRACES_SAMPLE_RATE).toBe(0.05);
    expect(resolveTracesSampleRate({})).toBe(0.05);
    expect(resolveTracesSampleRate({ SENTRY_TRACES_SAMPLE_RATE: "0.25" })).toBe(0.25);
    expect(
      resolveTracesSampleRate({ SENTRY_TRACES_SAMPLE_RATE: "0.25" }, { tracesSampleRate: 0.8 }),
    ).toBe(0.8);

    const sampler = createDefaultTracesSampler(
      { SENTRY_DSN: "https://key@o1.ingest.us.sentry.io/1" },
      { tunnel: { allowedDsns: ["https://browser@o1.ingest.us.sentry.io/2"] } },
    );
    expect(sampler(make_sampling_context("GET /health"))).toBe(0);
    expect(sampler(make_sampling_context("http.server", { "url.path": "/health" }))).toBe(0);
    expect(sampler(make_sampling_context("POST /monitoring?o=1"))).toBe(0);
    expect(sampler(make_sampling_context("GET /api/items"))).toBe(0.05);
    expect(sampler(make_sampling_context("GET /api/items", {}, 1))).toBe(1);

    const base_tunnel_sampler = createDefaultTracesSampler(
      { SENTRY_TRACES_SAMPLE_RATE: "0.4" },
      {
        tunnel: {
          allowedDsns: ["https://browser@o1.ingest.us.sentry.io/2"],
          basePath: "/api/sentry",
        },
      },
    );
    expect(base_tunnel_sampler(make_sampling_context("POST /api/sentry/envelope"))).toBe(0);
    expect(base_tunnel_sampler(make_sampling_context("GET /api/orders"))).toBe(0.4);
  });
});

describe("wrapWorker and wrapDurableObject", () => {
  it("bypasses withSentry completely when SENTRY_DSN is missing, keeping D1 proxy mocks untouched", async () => {
    const db_proxy = new Proxy(
      { prepare: () => ({ first: async () => ({ ok: 1 }) }) },
      {
        get(target, prop, receiver) {
          return Reflect.get(target, prop, receiver);
        },
      },
    );
    const worker = wrapWorker<{ SENTRY_DSN?: string; DB: typeof db_proxy }>({
      async fetch(_request, env) {
        const row = await env.DB.prepare().first();
        return Response.json(row);
      },
    });

    const response = await worker.fetch!(
      new Request("https://example.com/test"),
      { DB: db_proxy },
      { waitUntil: () => undefined },
    );
    expect(await response.json()).toEqual({ ok: 1 });
    expect(sentry_mocks.withSentry).not.toHaveBeenCalled();
  });

  it("is fail-open when withSentry throws before or after the business handler without double execution", async () => {
    const error_spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    let calls = 0;

    try {
      sentry_mocks.withSentry.mockImplementationOnce(() => {
        throw new Error("sentry boom before");
      });

      const worker = wrapWorker({
        async fetch(_request, _env, _ctx) {
          calls += 1;
          return new Response("ok", { status: 200 });
        },
      });

      const response = await worker.fetch!(
        new Request("https://example.com/"),
        { SENTRY_DSN: "https://key@o1.ingest.us.sentry.io/1" },
        { waitUntil: () => undefined },
      );
      expect(response.status).toBe(200);
      expect(calls).toBe(1);

      sentry_mocks.withSentry.mockImplementationOnce((_cb, handler) => ({
        ...handler,
        scheduled: undefined,
        queue: undefined,
        async fetch(req: Request, env: unknown, ctx: unknown) {
          await (handler["fetch"] as (r: Request, e: unknown, c: unknown) => Promise<Response>)(
            req,
            env,
            ctx,
          );
          throw new Error("sentry flush boom after");
        },
      }));

      const second_response = await worker.fetch!(
        new Request("https://example.com/"),
        { SENTRY_DSN: "https://key@o1.ingest.us.sentry.io/1" },
        { waitUntil: () => undefined },
      );
      expect(second_response.status).toBe(200);
      expect(calls).toBe(2);
    } finally {
      error_spy.mockRestore();
    }
  });

  it("bypasses instrumentDurableObjectWithSentry without DSN and falls back fail-open when instrumentation throws", () => {
    const error_spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      class SampleObject {
        readonly state: unknown;
        readonly env: { SENTRY_DSN?: string };

        constructor(state: unknown, env: { SENTRY_DSN?: string }) {
          this.state = state;
          this.env = env;
        }
      }

      const wrapped_object = wrapDurableObject(SampleObject);
      const plain = new wrapped_object({ id: "1" }, {});
      expect(plain).toBeInstanceOf(SampleObject);
      expect(sentry_mocks.instrumentDurableObjectWithSentry).not.toHaveBeenCalled();

      sentry_mocks.instrumentDurableObjectWithSentry.mockImplementationOnce(() => {
        throw new Error("do sentry init boom");
      });
      const fallback = new wrapped_object(
        { id: "2" },
        {
          SENTRY_DSN: "https://key@o1.ingest.us.sentry.io/1",
        },
      );
      expect(fallback).toBeInstanceOf(SampleObject);
      expect(sentry_mocks.instrumentDurableObjectWithSentry).toHaveBeenCalledTimes(1);
    } finally {
      error_spy.mockRestore();
    }
  });
});

describe("error handlers, defer, queue, MCP, metrics, AI span, health", () => {
  it("captures 5xx errors in honoSentryErrorHandler, strips ORM params, skips 4xx, and stays fail-open", async () => {
    const error_spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      const handler = honoSentryErrorHandler({ operation: "mcp" });
      const ctx_400 = makeHonoContext("GET", "/items");
      const res_400 = handler(
        new AppError({ code: "BAD_INPUT", message: "invalid", status: 400, detail: "bad input" }),
        ctx_400,
      );
      expect(res_400.status).toBe(400);
      expect(sentry_mocks.captureException).not.toHaveBeenCalled();

      const ctx_500 = makeHonoContext("POST", "/items");
      const res_500 = handler(
        new Error("Failed query: insert into users values (?)\nparams: secret@example.com"),
        ctx_500,
      );
      expect(res_500.status).toBe(500);
      expect(res_500.headers.get("content-type")).toBe("application/problem+json");
      expect(sentry_mocks.captureException).toHaveBeenCalledTimes(1);
      const captured = sentry_mocks.captureException.mock.calls[0]?.[0] as Error;
      expect(captured.message).toBe("Failed query: insert into users values (?)");
      expect(captured.message).not.toContain("secret@example.com");
      expect(sentry_mocks.set_tag).toHaveBeenCalledWith("operation", "mcp");

      sentry_mocks.withScope.mockImplementationOnce(() => {
        throw new Error("sentry crash");
      });
      const res_fail_open = handler(new Error("db down"), makeHonoContext("GET", "/fail-open"));
      expect(res_fail_open.status).toBe(500);
    } finally {
      error_spy.mockRestore();
    }
  });

  it("captures non-thrown 5xx responses and library errors without duplicating handled errors", async () => {
    const middleware = honoSentryResponseMiddleware({ operation: "auth" });
    const ctx_unreported = makeHonoContext("POST", "/api/auth/sign-in", 500);
    await middleware(ctx_unreported, async () => undefined);
    expect(sentry_mocks.captureException).toHaveBeenCalledTimes(1);
    expect(sentry_mocks.set_tag).toHaveBeenCalledWith("operation", "auth");

    sentry_mocks.captureException.mockClear();
    const ctx_reported = makeHonoContext("POST", "/api/auth/sign-in", 500);
    honoSentryErrorHandler()(new Error("already handled"), ctx_reported);
    sentry_mocks.captureException.mockClear();
    await middleware(ctx_reported, async () => undefined);
    expect(sentry_mocks.captureException).not.toHaveBeenCalled();

    const auth_reporter = createLibraryErrorReporter("better-auth");
    auth_reporter(new Error("invalid password"), 401);
    expect(sentry_mocks.captureException).not.toHaveBeenCalled();
    auth_reporter(new Error("internal auth error"), 500);
    expect(sentry_mocks.captureException).toHaveBeenCalledTimes(1);

    const error_spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      sentry_mocks.honoMiddleware.mockImplementationOnce(() => {
        throw new Error("middleware boom");
      });
      const wrapped_mw = honoSentryMiddleware({ use: vi.fn(), request: vi.fn(), routes: [] });
      let ran = false;
      await wrapped_mw(makeHonoContext("GET", "/ok", 200), async () => {
        ran = true;
      });
      expect(ran).toBe(true);
    } finally {
      error_spy.mockRestore();
    }
  });

  it("captures rejected defer tasks and swallows flush errors", async () => {
    const error_spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      const pending: Promise<unknown>[] = [];
      sentry_mocks.flush.mockRejectedValueOnce(new Error("flush network error"));

      defer(
        {
          waitUntil(promise) {
            pending.push(promise);
          },
        },
        "email.send",
        Promise.reject(new Error("smtp timeout")),
      );

      await Promise.all(pending);
      expect(sentry_mocks.captureException).toHaveBeenCalledTimes(1);
      expect(sentry_mocks.set_tag).toHaveBeenCalledWith("operation", "email.send");
      expect(sentry_mocks.flush).toHaveBeenCalledTimes(1);
    } finally {
      error_spy.mockRestore();
    }
  });

  it("records fatal on final queue retry attempt and error on earlier attempts", async () => {
    const consumer = wrapQueueConsumer(
      async (message: { body: { fail: boolean } }) => {
        if (message.body.fail) {
          throw new Error("job failed");
        }
      },
      { maxRetries: 2, operation: "dream.queue" },
    );

    const retry_early = vi.fn();
    const retry_final = vi.fn();
    const ack_ok = vi.fn();

    await consumer(
      {
        queue: "dream-queue",
        messages: [
          { body: { fail: false }, attempts: 1, ack: ack_ok, retry: vi.fn() },
          { body: { fail: true }, attempts: 2, ack: vi.fn(), retry: retry_early },
          { body: { fail: true }, attempts: 3, ack: vi.fn(), retry: retry_final },
        ],
      },
      {},
      { waitUntil: () => undefined },
    );

    expect(ack_ok).toHaveBeenCalledTimes(1);
    expect(retry_early).toHaveBeenCalledTimes(1);
    expect(retry_final).toHaveBeenCalledTimes(1);
    expect(sentry_mocks.set_level).toHaveBeenNthCalledWith(1, "error");
    expect(sentry_mocks.set_level).toHaveBeenNthCalledWith(2, "fatal");
  });

  it("wraps MCP server and captures isError tool responses", async () => {
    const tools = new Map<string, (...args: unknown[]) => unknown>();
    const fake_server = {
      registerTool(name: string, _schema: unknown, handler: (...args: unknown[]) => unknown) {
        tools.set(name, handler);
      },
    };

    wrapMcpServer(fake_server);
    expect(sentry_mocks.wrapMcpServerWithSentry).toHaveBeenCalledWith(fake_server, {
      recordInputs: false,
      recordOutputs: false,
    });

    fake_server.registerTool("search", {}, async () => ({
      isError: true,
      content: [{ type: "text", text: "failed" }],
    }));

    const handler = tools.get("search");
    const result = await handler?.({});
    expect(result).toEqual({
      isError: true,
      content: [{ type: "text", text: "failed" }],
    });
    expect(sentry_mocks.captureException).toHaveBeenCalledTimes(1);
    expect(sentry_mocks.set_tag).toHaveBeenCalledWith("mcp_tool", "search");
  });

  it("handles metrics and AI spans fail-open", async () => {
    const error_spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      countMetric("order.created", 1, { attributes: { plan: "pro" } });
      gaugeMetric("queue.depth", 4);
      distributionMetric("order.amount_jpy", 1200);
      expect(sentry_mocks.metrics.count).toHaveBeenCalledTimes(1);
      expect(sentry_mocks.metrics.gauge).toHaveBeenCalledTimes(1);
      expect(sentry_mocks.metrics.distribution).toHaveBeenCalledTimes(1);

      sentry_mocks.metrics.count.mockImplementationOnce(() => {
        throw new Error("metric boom");
      });
      expect(() => countMetric("order.created")).not.toThrow();

      const value = await withAiSpan({ model: "gpt-4o-mini", system: "openrouter" }, (record) => {
        record({ inputTokens: 100, outputTokens: 25, costUsd: 0.001 });
        return "done";
      });
      expect(value).toBe("done");
      expect(sentry_mocks.set_attribute).toHaveBeenCalledWith("gen_ai.usage.input_tokens", 100);
      expect(sentry_mocks.set_attribute).toHaveBeenCalledWith("gen_ai.usage.output_tokens", 25);
      expect(sentry_mocks.set_attribute).toHaveBeenCalledWith("gen_ai.usage.cost", 0.001);

      sentry_mocks.startSpan.mockRejectedValueOnce(new Error("span boom"));
      const fallback_value = await withAiSpan({ model: "gpt-4o-mini" }, () => "recovered");
      expect(fallback_value).toBe("recovered");

      captureFailure(new Error("fail-open"), { operation: "test" });
    } finally {
      error_spy.mockRestore();
    }
  });

  it("serves RFC health check with timeout, 503 on failure, and optional pass caching", async () => {
    let check_calls = 0;
    const ok_health = createHealthHandler({
      version: "1",
      cacheTtlMs: 5000,
      checks: {
        "db:connection": {
          componentType: "datastore",
          check: () => {
            check_calls += 1;
          },
        },
      },
    });

    const first = await ok_health({});
    const second = await ok_health({});
    expect(first.status).toBe(200);
    expect(first.headers.get("content-type")).toBe("application/health+json; charset=utf-8");
    expect(second.status).toBe(200);
    expect(check_calls).toBe(1);

    const failing_health = createHealthHandler({
      timeoutMs: 20,
      checks: {
        "db:connection": {
          componentType: "datastore",
          check: async () => {
            await new Promise((resolve) => setTimeout(resolve, 100));
          },
        },
      },
    });
    const failed = await failing_health({});
    expect(failed.status).toBe(503);
    const body = (await failed.json()) as { status: string };
    expect(body.status).toBe("fail");
  });
});
