import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";
import prettier from "eslint-config-prettier";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  prettier,
  {
    files: [
      "src/modules/**/*.{ts,tsx}",
      "src/components/**/*.{ts,tsx}",
      "src/context/**/*.{ts,tsx}",
    ],
    ignores: ["src/modules/AdminModule/components/operational-issues.tsx"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: [{ name: "@/lib/prisma", message: "UI must use an action or safe DTO." }],
          patterns: [
            {
              group: ["@/server/**"],
              allowTypeImports: true,
              message: "Runtime server modules cannot be imported by UI.",
            },
          ],
        },
      ],
    },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Additional ignores:
    "node_modules/**",
    "public/**",
    "coverage/**",
    ".test-postgres/**",
    ".test-artifacts/**",
    "test-results/**",
    "playwright-report/**",
  ]),
]);

export default eslintConfig;
