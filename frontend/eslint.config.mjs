import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";
import importBoundaries from "./eslint-rules/import-boundaries.mjs";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    files: ["src/**/*.{ts,tsx}"],
    rules: {
      "max-lines": ["error", { max: 300, skipBlankLines: true, skipComments: true }],
      "max-lines-per-function": ["warn", { max: 150, skipBlankLines: true, skipComments: true }],
    },
  },
  // 폴더 규칙: AGENTS.md "import 방향". 테스트(.mjs)는 node가 @/를 읽지 못해 상대 경로를 쓰므로 검사하지 않는다
  {
    files: ["src/**/*.{ts,tsx,js}"],
    plugins: { local: { rules: { "import-boundaries": importBoundaries } } },
    rules: { "local/import-boundaries": "error" },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
  ]),
]);

export default eslintConfig;
