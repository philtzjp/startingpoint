import type { Context } from "./context.ts";
import type { Level } from "./spec.ts";

export type Problem = {
  message: string;
  path?: string;
  option?: string;
  exemptable?: false;
};

export type Finding = Problem & {
  rule: string;
  level: Level;
  exempted?: string;
};

export type Check = (context: Context) => Problem[];

export function problem(message: string, path?: string): Problem {
  return path === undefined ? { message } : { message, path };
}
