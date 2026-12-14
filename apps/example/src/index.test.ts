import { defineConfig } from "@startingpoint/config";
import { describe, expect, it } from "vite-plus/test";

import { createExampleApp } from "./index.ts";

describe("createExampleApp", () => {
  it("resolves shared Vite+ preset from @startingpoint/config", () => {
    const config = defineConfig();
    expect(config.run?.tasks?.["verify"]).toEqual({
      command: [],
      dependsOn: ["check", "fallow", "repository"],
    });
  });

  it("logs startup config without secrets and serves health and RFC 9457 error responses", async () => {
    const lines: string[] = [];
    const secret = "example-api-token-secret";
    const app = createExampleApp(
      {
        SERVICE_NAME: "example",
        SERVICE_VERSION: "0.1.0",
        DEPLOYMENT_ENVIRONMENT: "staging",
        API_TOKEN: secret,
      },
      (line) => lines.push(line),
    );

    const okResponse = app.handleRequest("req-1", "/health");
    expect(okResponse.status).toBe(200);
    expect(await okResponse.json()).toEqual({ ok: true });

    const missingResponse = app.handleRequest("req-2", "/missing");
    expect(missingResponse.status).toBe(404);
    expect(missingResponse.headers.get("content-type")).toBe("application/problem+json");
    expect(await missingResponse.json()).toEqual({
      type: "about:blank",
      title: "Not Found",
      status: 404,
      detail: "The requested route does not exist.",
      instance: "req-2",
      code: "ROUTE_NOT_FOUND",
    });

    expect(lines).toHaveLength(3);
    for (const line of lines) {
      expect(line).not.toContain(secret);
    }
  });
});
