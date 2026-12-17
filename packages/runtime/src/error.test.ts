import { describe, expect, it } from "vite-plus/test";

import {
  AppError,
  createProblemDetails,
  createProblemResponse,
  formatErrorMessage,
  isAppError,
  sanitizeErrorMessage,
  serializeError,
  toProblemDetails,
} from "./error.ts";

describe("AppError and serializeError", () => {
  it("preserves code, status, safe context, and nested cause chain", () => {
    const rootCause = new Error("connection reset");
    const middleError = new AppError({
      code: "UPSTREAM_FAILED",
      message: "upstream request failed",
      status: 502,
      cause: rootCause,
      context: { target: "billing-api" },
    });
    const topError = new AppError({
      code: "CHECKOUT_UNAVAILABLE",
      message: "checkout could not complete",
      status: 503,
      cause: middleError,
      context: { route: "/checkout" },
      detail: "Please retry later.",
    });

    expect(isAppError(topError)).toBe(true);
    expect(isAppError(rootCause)).toBe(false);
    expect(topError.cause).toBe(middleError);

    const serialized = serializeError(topError);
    expect(serialized.name).toBe("AppError");
    expect(serialized.code).toBe("CHECKOUT_UNAVAILABLE");
    expect(serialized.status).toBe(503);
    expect(serialized.context).toEqual({ route: "/checkout" });
    expect(serialized.stack).toContain("AppError");

    expect(serialized.cause?.code).toBe("UPSTREAM_FAILED");
    expect(serialized.cause?.status).toBe(502);
    expect(serialized.cause?.context).toEqual({ target: "billing-api" });

    expect(serialized.cause?.cause?.name).toBe("Error");
    expect(serialized.cause?.cause?.message).toBe("connection reset");
  });

  it("handles circular causes, AggregateError, maxDepth, and non-Error values", () => {
    const first = new Error("first");
    const second = new Error("second", { cause: first });
    (first as { cause?: unknown }).cause = second;

    const circular = serializeError(first);
    expect(circular.cause?.cause?.name).toBe("CircularError");

    const aggregate = new AggregateError([new Error("one"), "two"], "multiple failures");
    const serializedAggregate = serializeError(aggregate);
    expect(serializedAggregate.errors).toHaveLength(2);
    expect(serializedAggregate.errors?.[0]?.message).toBe("one");
    expect(serializedAggregate.errors?.[1]).toEqual({ name: "NonError", message: "two" });

    const deep = new Error("a", { cause: new Error("b", { cause: new Error("c") }) });
    const limited = serializeError(deep, { maxDepth: 2 });
    expect(limited.cause?.cause?.name).toBe("MaxDepthError");

    expect(serializeError("plain failure")).toEqual({
      name: "NonError",
      message: "plain failure",
    });
  });

  it("strips ORM bound params from serialized error message, stack, and formatted message", () => {
    const raw_message =
      "Failed query: select * from users where email = ?\nparams: alice@example.com,secret-token";
    const orm_error = new Error(raw_message);
    const wrapped = new AppError({
      code: "DB_QUERY_FAILED",
      message: "query failed",
      cause: orm_error,
    });

    const serialized = serializeError(wrapped);
    expect(serialized.cause?.message).toBe("Failed query: select * from users where email = ?");
    expect(serialized.cause?.stack).not.toContain("alice@example.com");
    expect(serialized.cause?.stack).not.toContain("secret-token");
    expect(formatErrorMessage(orm_error)).toBe("Failed query: select * from users where email = ?");
    expect(sanitizeErrorMessage(raw_message)).toBe(
      "Failed query: select * from users where email = ?",
    );
  });
});

describe("RFC 9457 Problem Details", () => {
  it("defaults type to about:blank and sets instance to requestId", () => {
    const error = new AppError({
      code: "ITEM_NOT_FOUND",
      message: "item 42 not found in db",
      status: 404,
      detail: "The requested item does not exist.",
    });

    const problem = toProblemDetails(error, { requestId: "req-abc-123" });
    expect(problem).toEqual({
      type: "about:blank",
      title: "Not Found",
      status: 404,
      detail: "The requested item does not exist.",
      instance: "req-abc-123",
      code: "ITEM_NOT_FOUND",
    });
  });

  it("uses custom type URL when provided and avoids leaking unknown error messages", () => {
    const internal = new Error("SELECT * FROM users failed");
    const problem = toProblemDetails(internal, {
      requestId: "req-500",
      type: "https://errors.example.com/internal",
      title: "Unexpected Failure",
    });

    expect(problem).toEqual({
      type: "https://errors.example.com/internal",
      title: "Unexpected Failure",
      status: 500,
      instance: "req-500",
    });
    expect(problem.detail).toBeUndefined();
  });

  it("creates HTTP Response with application/problem+json content type", async () => {
    const problem = createProblemDetails({
      status: 422,
      requestId: "req-422",
      detail: "Invalid payload.",
      code: "INVALID_INPUT",
    });
    const response = createProblemResponse(problem);

    expect(response.status).toBe(422);
    expect(response.headers.get("content-type")).toBe("application/problem+json");
    expect(await response.json()).toEqual({
      type: "about:blank",
      title: "Unprocessable Content",
      status: 422,
      detail: "Invalid payload.",
      instance: "req-422",
      code: "INVALID_INPUT",
    });
  });
});
