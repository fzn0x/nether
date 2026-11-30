// @ts-check
import js from "@eslint/js";
import prettier from "eslint-config-prettier/flat";
import { defineConfig, globalIgnores } from "eslint/config";
import globals from "globals";
import tseslint from "typescript-eslint";

export default defineConfig(
  globalIgnores([
    "**/dist/",
    "**/build/",
    "**/coverage/",
    "**/.astro/",
    "**/.mygo/",
    // The mobile apps' native projects, with the page Capacitor copies into them.
    "apps/mobile/android/",
    "apps/mobile/ios/",
    "**/playwright-report/",
    "**/test-results/",
    "apps/desktop/src/mygo.ts",
    "docs/adr/0002-editor-spike/",
  ]),
  js.configs.recommended,
  tseslint.configs.strictTypeChecked,
  tseslint.configs.stylisticTypeChecked,
  {
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
  },
  {
    files: ["**/*.{js,mjs,cjs}"],
    extends: [tseslint.configs.disableTypeChecked],
    languageOptions: {
      globals: globals.node,
    },
  },
  {
    // The site's types come from `astro sync`, which needs a newer Node.js
    // than the rest of the repository; its typecheck script covers them.
    files: ["apps/docs-site/**"],
    extends: [tseslint.configs.disableTypeChecked],
  },
  {
    // Enterprise features plug in through extension points; nothing
    // outside enterprise/ may depend on them (docs/requirements.md#editions).
    // The web app's end-to-end server is the one exception: it runs the
    // server with the modules, as the image does (ADR 0079).
    ignores: ["enterprise/**", "apps/web/e2e/server.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["@nether/enterprise-*", "**/enterprise/**"],
              message:
                "Code outside enterprise/ must not depend on it; register an extension point instead.",
            },
          ],
        },
      ],
    },
  },
  {
    // Nether's integrations are built-in plugins that run apart, written
    // only against the public SDK, so they prove it (ADR 0090): nothing of
    // the app's, and no package of the repository but the SDK.
    files: [
      "apps/desktop/src/plugins/calendar/**",
      "apps/desktop/src/plugins/github/**",
      "apps/desktop/src/plugins/google-drive/**",
      "apps/desktop/src/plugins/slack/**",
    ],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["../*", "@nether/*", "!@nether/plugin-api"],
              message:
                "An integration imports only @nether/plugin-api and its own files, as any plugin could.",
            },
            {
              group: ["@nether/enterprise-*", "**/enterprise/**"],
              message:
                "Code outside enterprise/ must not depend on it; register an extension point instead.",
            },
          ],
        },
      ],
    },
  },
  prettier,
);
