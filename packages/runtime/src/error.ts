export type ErrorContext = Readonly<Record<string, unknown>>;

export type AppErrorOptions = {
  readonly code: string;
  readonly message: string;
  readonly status?: number;
  readonly cause?: unknown;
  readonly context?: ErrorContext;
  readonly type?: string;
  readonly title?: string;
  readonly detail?: string;
};

export type SerializedError = {
  readonly name: string;
  readonly message: string;
  readonly code?: string;
  readonly status?: number;
  readonly context?: ErrorContext;
  readonly stack?: string;
  readonly cause?: SerializedError;
  readonly errors?: readonly SerializedError[];
};

export type SerializeErrorOptions = {
  readonly maxDepth?: number;
};

export type ProblemDetails = {
  readonly type: string;
  readonly title: string;
  readonly status: number;
  readonly detail?: string;
  readonly instance?: string;
  readonly code?: string;
};

export type ProblemDetailsInput = {
  readonly status: number;
  readonly type?: string;
  readonly title?: string;
  readonly detail?: string;
  readonly instance?: string;
  readonly requestId?: string;
  readonly code?: string;
};

export type ToProblemDetailsOptions = {
  readonly type?: string;
  readonly title?: string;
  readonly status?: number;
  readonly detail?: string;
  readonly instance?: string;
  readonly requestId?: string;
  readonly code?: string;
};

type MutableSerializedError = {
  name: string;
  message: string;
  code?: string;
  status?: number;
  context?: ErrorContext;
  stack?: string;
  cause?: SerializedError;
  errors?: readonly SerializedError[];
};

const DEFAULT_STATUS_TITLES: Readonly<Record<number, string>> = {
  400: "Bad Request",
  401: "Unauthorized",
  403: "Forbidden",
  404: "Not Found",
  405: "Method Not Allowed",
  409: "Conflict",
  410: "Gone",
  422: "Unprocessable Content",
  429: "Too Many Requests",
  500: "Internal Server Error",
  501: "Not Implemented",
  502: "Bad Gateway",
  503: "Service Unavailable",
  504: "Gateway Timeout",
};

const DEFAULT_MAX_DEPTH = 10;
const ORM_PARAMS_MESSAGE_PATTERN = /\r?\nparams:[\s\S]*$/;
const ORM_PARAMS_STACK_PATTERN = /\r?\nparams:[\s\S]*?(?=\r?\n\s+at\s|$)/;

export function sanitizeErrorMessage(message: string): string {
  return message.replace(ORM_PARAMS_MESSAGE_PATTERN, "");
}

function sanitizeErrorStack(stack: string): string {
  return stack.replace(ORM_PARAMS_STACK_PATTERN, "");
}

export function formatErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return sanitizeErrorMessage(error.message);
  }
  if (typeof error === "string") {
    return sanitizeErrorMessage(error);
  }
  try {
    return sanitizeErrorMessage(String(error));
  } catch {
    return "[Unserializable]";
  }
}

function statusTitle(status: number): string {
  return DEFAULT_STATUS_TITLES[status] ?? "Error";
}

export class AppError extends Error {
  readonly code: string;
  readonly status: number;
  readonly context?: ErrorContext;
  readonly type?: string;
  readonly title?: string;
  readonly detail?: string;

  constructor(options: AppErrorOptions) {
    super(options.message, options.cause !== undefined ? { cause: options.cause } : undefined);
    this.name = "AppError";
    this.code = options.code;
    this.status = options.status ?? 500;
    if (options.context !== undefined) {
      this.context = options.context;
    }
    if (options.type !== undefined) {
      this.type = options.type;
    }
    if (options.title !== undefined) {
      this.title = options.title;
    }
    if (options.detail !== undefined) {
      this.detail = options.detail;
    }
  }
}

export function isAppError(value: unknown): value is AppError {
  return value instanceof AppError;
}

function serializeNonError(value: unknown): SerializedError {
  if (typeof value === "string") {
    return { name: "NonError", message: sanitizeErrorMessage(value) };
  }
  try {
    return { name: "NonError", message: sanitizeErrorMessage(String(value)) };
  } catch {
    return { name: "NonError", message: "[Unserializable]" };
  }
}

function attachAppMetadata(error: Error, target: MutableSerializedError): void {
  if (isAppError(error)) {
    target.code = error.code;
    target.status = error.status;
    if (error.context !== undefined) {
      target.context = error.context;
    }
  }
  if (error.stack !== undefined) {
    target.stack = sanitizeErrorStack(error.stack);
  }
}

function attachNestedErrors(
  error: Error,
  target: MutableSerializedError,
  nextDepth: number,
  maxDepth: number,
  seen: WeakSet<Error>,
): void {
  if ("cause" in error && error.cause !== undefined) {
    target.cause = serializeErrorNode(error.cause, nextDepth, maxDepth, seen);
  }
  if (error instanceof AggregateError) {
    target.errors = error.errors.map((child) =>
      serializeErrorNode(child, nextDepth, maxDepth, seen),
    );
  }
}

function serializeErrorNode(
  error: unknown,
  depth: number,
  maxDepth: number,
  seen: WeakSet<Error>,
): SerializedError {
  if (depth >= maxDepth) {
    return { name: "MaxDepthError", message: "Error cause depth limit reached" };
  }
  if (!(error instanceof Error)) {
    return serializeNonError(error);
  }
  if (seen.has(error)) {
    return { name: "CircularError", message: "Circular error cause detected" };
  }
  seen.add(error);

  const result: MutableSerializedError = {
    name: error.name,
    message: sanitizeErrorMessage(error.message),
  };
  attachAppMetadata(error, result);
  attachNestedErrors(error, result, depth + 1, maxDepth, seen);
  return result;
}

export function serializeError(
  error: unknown,
  options: SerializeErrorOptions = {},
): SerializedError {
  const maxDepth = options.maxDepth ?? DEFAULT_MAX_DEPTH;
  return serializeErrorNode(error, 0, maxDepth, new WeakSet<Error>());
}

export function createProblemDetails(input: ProblemDetailsInput): ProblemDetails {
  const type = input.type !== undefined && input.type !== "" ? input.type : "about:blank";
  const title = input.title ?? statusTitle(input.status);
  const instance = input.requestId ?? input.instance;

  const problem: {
    type: string;
    title: string;
    status: number;
    detail?: string;
    instance?: string;
    code?: string;
  } = {
    type,
    title,
    status: input.status,
  };

  if (input.detail !== undefined) {
    problem.detail = input.detail;
  }
  if (instance !== undefined) {
    problem.instance = instance;
  }
  if (input.code !== undefined) {
    problem.code = input.code;
  }

  return problem;
}

export function toProblemDetails(
  error: unknown,
  options: ToProblemDetailsOptions = {},
): ProblemDetails {
  const appError = isAppError(error) ? error : undefined;
  const status = options.status ?? appError?.status ?? 500;
  const type = options.type ?? appError?.type;
  const title = options.title ?? appError?.title;
  const detail = options.detail ?? appError?.detail;
  const instance = options.requestId ?? options.instance;
  const code = options.code ?? appError?.code;

  return createProblemDetails({
    status,
    ...(type !== undefined ? { type } : {}),
    ...(title !== undefined ? { title } : {}),
    ...(detail !== undefined ? { detail } : {}),
    ...(instance !== undefined ? { instance } : {}),
    ...(code !== undefined ? { code } : {}),
  });
}

export function createProblemResponse(problem: ProblemDetails): Response {
  return new Response(JSON.stringify(problem), {
    status: problem.status,
    headers: {
      "content-type": "application/problem+json",
    },
  });
}
