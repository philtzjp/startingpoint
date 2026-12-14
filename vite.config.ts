import { defineConfig } from "./packages/config/src/index.ts";

export default defineConfig({
  run: {
    tasks: {
      repository: {
        command:
          "vp run --filter @startingpoint/config build && node packages/config/bin/check-repository.mjs",
        cache: false,
      },
    },
  },
});
