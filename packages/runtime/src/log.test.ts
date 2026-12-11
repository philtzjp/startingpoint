import { describe, expect, it, vi } from "vite-plus/test";

import { parseEnv } from "./env.ts";
import { AppError } from "./error.ts";
import { createLogger, redactSecrets, resolveLogLevel } from "./log.ts";

describe("resolveLogLevel", () => {
  it("resolves valid levels case-insensitively and defaults to info", () => {
    expect(resolveLogLevel("DEBUG")).toBe("debug");
    expect(resolveLogLevel(" info ")).toBe("info");
    expect(resolveLogLevel("warn")).toBe("warn");
    expect(resolveLogLevel("ERROR")).toBe("error");
    expect(resolveLogLevel(undefined)).toBe("info");
    expect(resolveLogLevel("verbose")).toBe("info");
  });
});

describe("redactSecrets", () => {
  it("redacts secret values recursively regardless of key name and handles overlapping secrets", () => {
    const longSecret = "token-secret-longer-value";
    const shortSecret = "token-secret";

    const input = {
      publicLabel: "api_key_is_not_a_secret_by_name",
      note: `Bearer ${longSecret} and ${shortSecret}`,
      nested: {
        items: [{ raw: longSecret }, shortSecret],
      },
      pin: 987654,
    };

    const redacted = redactSecrets(input, [shortSecret, longSecret, "987654", ""]) as Record<
      string,
      unknown
    >;

    expect(redacted["publicLabel"]).toBe("api_key_is_not_a_secret_by_name");
    expect(redacted["note"]).toBe("Bearer [REDACTED] and [REDACTED]");
    expect(redacted["nested"]).toEqual({
      items: [{ raw: "[REDACTED]" }, "[REDACTED]"],
    });
    expect(redacted["pin"]).toBe("[REDACTED]");
  });

  it("handles circular references safely", () => {
    const obj: Record<string, unknown> = { label: "secret-abc" };
    obj["self"] = obj;

    const redacted = redactSecrets(obj, ["secret-abc"]) as Record<string, unknown>;
    expect(redacted["label"]).toBe("[REDACTED]");
    expect(redacted["self"]).toBe("[Circular]");
  });
});

describe("createLogger", () => {
  it("emits single-line JSON with OTel field names and redacts secrets from env", () => {
    const lines: string[] = [];
    const env = parseEnv(
      {
        SERVICE_NAME: { type: "string" },
        API_TOKEN: { type: "string", secret: true },
      },
      {
        SERVICE_NAME: "billing",
        API_TOKEN: "live-token-xyz-999",
      },
    );

    const logger = createLogger({
      serviceName: env.values.SERVICE_NAME,
      serviceVersion: "1.2.3",
      deploymentEnvironment: "production",
      secrets: env.secrets,
      level: "info",
      now: () => new Date("2026-12-11T00:00:00.000Z"),
      sink: (line) => lines.push(line),
    });

    const reqLogger = logger.child({ requestId: "req-42" });
    reqLogger.debug("ignored.debug", { step: 1 });
    reqLogger.info("http.request.completed", {
      route: "/invoices",
      status: 200,
      duration_ms: 18,
      headerSnapshot: "Authorization: Bearer live-token-xyz-999",
    });

    expect(lines).toHaveLength(1);
    expect(lines[0]).not.toContain("\n");
    expect(lines[0]).not.toContain("live-token-xyz-999");

    const parsed = JSON.parse(lines[0] ?? "{}") as Record<string, unknown>;
    expect(parsed).toEqual({
      timestamp: "2026-12-11T00:00:00.000Z",
      level: "info",
      event: "http.request.completed",
      "service.name": "billing",
      "service.version": "1.2.3",
      "deployment.environment": "production",
      "request.id": "req-42",
      route: "/invoices",
      status: 200,
      duration_ms: 18,
      headerSnapshot: "Authorization: Bearer [REDACTED]",
    });
  });

  it("serializes AppError cause chains and redacts secrets embedded in errors", () => {
    const lines: string[] = [];
    const secret = "db-password-secret-001";
    const logger = createLogger({
      serviceName: "orders",
      secrets: [secret],
      level: "error",
      now: () => new Date("2026-12-11T01:00:00.000Z"),
      sink: (line) => lines.push(line),
    });

    const root = new Error(`connect postgres://user:${secret}@db:5432 failed`);
    const appError = new AppError({
      code: "DB_CONNECT_FAILED",
      message: "database unavailable",
      status: 503,
      cause: root,
      context: { host: "db" },
    });

    logger.error("request.failed", { requestId: "req-err-1", error: appError });

    expect(lines).toHaveLength(1);
    expect(lines[0]).not.toContain(secret);

    const parsed = JSON.parse(lines[0] ?? "{}") as {
      "request.id": string;
      error: {
        code: string;
        status: number;
        cause: { message: string };
      };
    };
    expect(parsed["request.id"]).toBe("req-err-1");
    expect(parsed.error.code).toBe("DB_CONNECT_FAILED");
    expect(parsed.error.status).toBe(503);
    expect(parsed.error.cause.message).toBe("connect postgres://user:[REDACTED]@db:5432 failed");
  });

  it("respects LOG_LEVEL from process.env and defaults to console.log sink", () => {
    const original = process.env["LOG_LEVEL"];
    process.env["LOG_LEVEL"] = "warn";
    const spy = vi.spyOn(console, "log").mockImplementation(() => undefined);

    try {
      const logger = createLogger({
        serviceName: "worker",
        now: () => new Date("2026-12-11T02:00:00.000Z"),
      });

      expect(logger.level).toBe("warn");
      logger.info("job.started", { job: "sync" });
      logger.warn("job.retried", { job: "sync", attempt: 2 });

      expect(spy).toHaveBeenCalledTimes(1);
      const line = spy.mock.calls[0]?.[0] as string;
      const parsed = JSON.parse(line) as Record<string, unknown>;
      expect(parsed["level"]).toBe("warn");
      expect(parsed["event"]).toBe("job.retried");
    } finally {
      spy.mockRestore();
      if (original === undefined) {
        delete process.env["LOG_LEVEL"];
      } else {
        process.env["LOG_LEVEL"] = original;
      }
    }
  });
});
