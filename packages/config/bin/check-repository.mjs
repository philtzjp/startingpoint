#!/usr/bin/env node
import { main } from "../dist/repository.js";

process.exitCode = await main(process.argv.slice(2), {
  cwd: process.cwd(),
  env: process.env,
  now: new Date(),
  fetcher: fetch,
  write: (text) => process.stdout.write(text),
});
