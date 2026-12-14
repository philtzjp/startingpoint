import { describe, expect, it } from "vite-plus/test";

import { loadSpec } from "../../repository.ts";
import { isAllowedFileName } from "./file-names.ts";

const allowed = (path: string) => isAllowedFileName(path, loadSpec().file_names);

describe("isAllowedFileName", () => {
  it("accepts kebab-case names with dotted parts", () => {
    for (const path of [
      "src/user-profile.ts",
      "src/index.test.ts",
      "vite.config.ts",
      "env.d.ts",
      "a/b-2.css",
    ]) {
      expect(allowed(path), path).toBe(true);
    }
  });

  it("rejects camelCase, snake_case and PascalCase where no framework needs them", () => {
    for (const path of [
      "src/userProfile.ts",
      "src/user_profile.ts",
      "src/UserProfile.ts",
      "src/user-profile.Test.ts",
    ]) {
      expect(allowed(path), path).toBe(false);
    }
  });

  it("accepts the names that frameworks require", () => {
    for (const path of [
      "components/UserCard.vue",
      "components/UserCard.tsx",
      "Sources/AppKit/AudioEngine.swift",
      "Sources/AppKit/String+Escape.swift",
      "skrivt/skrivtApp.swift",
      "src/main_window.rs",
      "pages/[id].vue",
      "pages/[...slug].vue",
      "pages/[[optional]].vue",
      "server/api/users/[id].get.ts",
      "app.vue",
      "composables/useAuth.ts",
    ]) {
      expect(allowed(path), path).toBe(true);
    }
  });

  it("keeps each exception to its own file types", () => {
    for (const path of ["src/UserCard.ts", "src/main_window.ts", "composables/useAuth.vue"]) {
      expect(allowed(path), path).toBe(false);
    }
  });

  it("does not check dotfiles or other file types", () => {
    for (const path of [
      ".eslintrc.cjs",
      "README.md",
      "Dockerfile",
      "assets/Logo.PNG",
      "Info.plist",
    ]) {
      expect(allowed(path), path).toBe(true);
    }
  });
});
