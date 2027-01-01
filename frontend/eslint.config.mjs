import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

// Accessing storage throws where it is blocked (cookies off, some private modes),
// and a throw in a mount effect blanks the page. lib/hooks.ts guards it once.
const STORAGE_MESSAGE = "Use readStored / writeStored / useStoredState from @/lib/hooks.";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    files: [
      "src/components/{portfolio,chat,blog,lab,ui}/**",
      "src/lib/*.ts",
      "src/app/layout.tsx",
      "src/app/global-error.tsx",
      "src/app/(portfolio)/**",
      "src/app/chat/**",
    ],
    ignores: ["src/lib/hooks.ts"],
    rules: {
      "no-restricted-globals": [
        "error",
        { name: "localStorage", message: STORAGE_MESSAGE },
        { name: "sessionStorage", message: STORAGE_MESSAGE },
      ],
      "no-restricted-properties": [
        "error",
        { object: "window", property: "localStorage", message: STORAGE_MESSAGE },
        { object: "window", property: "sessionStorage", message: STORAGE_MESSAGE },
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
  ]),
]);

export default eslintConfig;
