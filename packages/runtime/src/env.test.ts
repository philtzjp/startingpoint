import { describe, expect, it } from "vite-plus/test";

import { EnvValidationError, parseEnv } from "./env.ts";

describe("parseEnv", () => {
  it("parses string, number, boolean, url, and enum fields with defaults and optionals", () => {
    const result = parseEnv(
      {
        SERVICE_NAME: { type: "string" },
        PORT: { type: "number", integer: true, min: 1, max: 65535, default: 3000 },
        RATIO: { type: "number", min: 0, max: 1 },
        DEBUG: { type: "boolean", default: false },
        ENDPOINT: { type: "url" },
        ENV: { type: "enum", values: ["development", "staging", "production"] },
        OPTIONAL_NOTE: { type: "string", required: false },
        EMPTY_OK: { type: "string", allowEmpty: true },
        API_KEY: { type: "string", secret: true },
      },
      {
        SERVICE_NAME: "example",
        RATIO: "0.75",
        DEBUG: "true",
        ENDPOINT: "https://api.example.com/v1",
        ENV: "production",
        EMPTY_OK: "",
        API_KEY: "sk-live-secret-999",
      },
    );

    expect(result.values).toEqual({
      SERVICE_NAME: "example",
      PORT: 3000,
      RATIO: 0.75,
      DEBUG: true,
      ENDPOINT: "https://api.example.com/v1",
      ENV: "production",
      OPTIONAL_NOTE: undefined,
      EMPTY_OK: "",
      API_KEY: "sk-live-secret-999",
    });

    expect(result.secrets.has("sk-live-secret-999")).toBe(true);
    expect(result.secrets.size).toBe(1);
    expect(result.publicValues).toEqual({
      SERVICE_NAME: "example",
      PORT: 3000,
      RATIO: 0.75,
      DEBUG: true,
      ENDPOINT: "https://api.example.com/v1",
      ENV: "production",
      OPTIONAL_NOTE: undefined,
      EMPTY_OK: "",
    });
    expect("API_KEY" in result.publicValues).toBe(false);
  });

  it("supports boolean 1/0/true/false case-insensitively", () => {
    const result = parseEnv(
      {
        A: { type: "boolean" },
        B: { type: "boolean" },
        C: { type: "boolean" },
        D: { type: "boolean" },
      },
      { A: "TRUE", B: "1", C: "False", D: "0" },
    );

    expect(result.values).toEqual({ A: true, B: true, C: false, D: false });
  });

  it("collects all missing and invalid variables together without leaking any values", () => {
    const sensitiveBadSecret = "super-sensitive-wrong-value-12345";
    const sensitiveBadNumber = "not-a-number-secret-98765";
    const sensitiveBadEnum = "forbidden-stage-xyz";

    let caught: unknown;
    try {
      parseEnv(
        {
          MISSING_STR: { type: "string" },
          MISSING_SECRET: { type: "string", secret: true },
          BAD_PORT: { type: "number", integer: true, min: 1 },
          BAD_FLOAT: { type: "number", max: 10 },
          BAD_BOOL: { type: "boolean" },
          BAD_URL: { type: "url", secret: true },
          BAD_ENUM: { type: "enum", values: ["dev", "prod"] },
        },
        {
          BAD_PORT: sensitiveBadNumber,
          BAD_FLOAT: "99.5",
          BAD_BOOL: "yes",
          BAD_URL: sensitiveBadSecret,
          BAD_ENUM: sensitiveBadEnum,
        },
      );
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(EnvValidationError);
    const validationError = caught as EnvValidationError;
    expect(validationError.issues).toHaveLength(7);
    expect(validationError.issues.map((i) => `${i.name}:${i.reason}`)).toEqual([
      "MISSING_STR:missing",
      "MISSING_SECRET:missing",
      "BAD_PORT:invalid",
      "BAD_FLOAT:invalid",
      "BAD_BOOL:invalid",
      "BAD_URL:invalid",
      "BAD_ENUM:invalid",
    ]);

    expect(validationError.message).toContain("MISSING_STR");
    expect(validationError.message).toContain("MISSING_SECRET");
    expect(validationError.message).toContain("BAD_URL");
    expect(validationError.message).not.toContain(sensitiveBadSecret);
    expect(validationError.message).not.toContain(sensitiveBadNumber);
    expect(validationError.message).not.toContain(sensitiveBadEnum);
    expect(validationError.message).not.toContain("99.5");
    expect(validationError.message).not.toContain("yes");
  });

  it("rejects non-integer numbers when integer is required and enforces min", () => {
    expect(() =>
      parseEnv(
        {
          COUNT: { type: "number", integer: true, min: 1 },
        },
        { COUNT: "1.5" },
      ),
    ).toThrow(EnvValidationError);

    expect(() =>
      parseEnv(
        {
          COUNT: { type: "number", integer: true, min: 1 },
        },
        { COUNT: "0" },
      ),
    ).toThrow(EnvValidationError);
  });

  it("collects secret values even when supplied by default or numeric type", () => {
    const result = parseEnv(
      {
        PIN: { type: "number", secret: true },
        FALLBACK_TOKEN: { type: "string", secret: true, default: "default-secret-token" },
      },
      { PIN: " 424242 " },
    );

    expect(result.secrets.has(" 424242 ")).toBe(true);
    expect(result.secrets.has("424242")).toBe(true);
    expect(result.secrets.has("default-secret-token")).toBe(true);
  });
});
