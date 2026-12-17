import { parseEnv } from "@startingpoint/runtime/env";
import type { EnvSource } from "@startingpoint/runtime/env";
import { AppError, createProblemResponse, toProblemDetails } from "@startingpoint/runtime/error";
import { createLogger } from "@startingpoint/runtime/log";
import type { Logger } from "@startingpoint/runtime/log";
import { createHealthHandler, defer, wrapWorker } from "@startingpoint/runtime/sentry";
import type { ExecutionContextLike, SentryEnvLike } from "@startingpoint/runtime/sentry";

const EXAMPLE_ENV_SCHEMA = {
  SERVICE_NAME: { type: "string", default: "example" },
  SERVICE_VERSION: { type: "string", default: "0.1.0" },
  DEPLOYMENT_ENVIRONMENT: {
    type: "enum",
    values: ["development", "staging", "production"],
    default: "development",
  },
  API_TOKEN: { type: "string", secret: true },
  SENTRY_DSN: { type: "url", required: false },
} as const;

export type ExampleApp = {
  readonly logger: Logger;
  readonly handleRequest: (requestId: string, route: string) => Response;
};

export function createExampleApp(source?: EnvSource, sink?: (line: string) => void): ExampleApp {
  const env = parseEnv(EXAMPLE_ENV_SCHEMA, source);
  const logger = createLogger({
    serviceName: env.values.SERVICE_NAME,
    serviceVersion: env.values.SERVICE_VERSION,
    deploymentEnvironment: env.values.DEPLOYMENT_ENVIRONMENT,
    secrets: env.secrets,
    ...(sink !== undefined ? { sink } : {}),
  });

  logger.info("app.startup", { config: env.publicValues });

  const handleRequest = (requestId: string, route: string): Response => {
    const start = Date.now();
    const requestLogger = logger.child({ requestId });

    try {
      if (route === "/health") {
        const response = Response.json({ ok: true });
        requestLogger.info("http.request.completed", {
          route,
          status: response.status,
          duration_ms: Date.now() - start,
        });
        return response;
      }

      throw new AppError({
        code: "ROUTE_NOT_FOUND",
        message: `route ${route} not found`,
        status: 404,
        context: { route },
        detail: "The requested route does not exist.",
      });
    } catch (error) {
      const problem = toProblemDetails(error, { requestId });
      requestLogger.error("http.request.failed", {
        route,
        status: problem.status,
        duration_ms: Date.now() - start,
        error,
      });
      return createProblemResponse(problem);
    }
  };

  return { logger, handleRequest };
}

export function createExampleWorker(onBackgroundTask?: () => Promise<void>) {
  const health = createHealthHandler<SentryEnvLike>({
    version: "1",
    releaseId: (env) => env.CF_VERSION_METADATA?.id,
  });

  return wrapWorker<SentryEnvLike>({
    async fetch(request: Request, env: SentryEnvLike, ctx: ExecutionContextLike) {
      const url = new URL(request.url);
      if (url.pathname === "/health") {
        return await health(env);
      }
      if (onBackgroundTask !== undefined) {
        defer(ctx, "example.background", onBackgroundTask());
      }
      return Response.json({ ok: true });
    },
  });
}
