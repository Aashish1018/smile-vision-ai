import js from "@eslint/js";
import globals from "globals";
import reactHooks from "eslint-plugin-react-hooks";
import reactRefresh from "eslint-plugin-react-refresh";
import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["dist", "src/lib/api-types.ts", "playwright-report", "test-results"] },
  {
    extends: [js.configs.recommended, ...tseslint.configs.recommended],
    files: ["**/*.{ts,tsx}"],
    languageOptions: {
      ecmaVersion: 2020,
      globals: globals.browser,
    },
    plugins: {
      "react-hooks": reactHooks,
      "react-refresh": reactRefresh,
    },
    rules: {
      ...reactHooks.configs.recommended.rules,
      "react-refresh/only-export-components": ["warn", { allowConstantExport: true }],
    },
  },
  {
    // Both only stop working once somebody opens the page, on an iPhone from before 2023. Tests run in Node.
    files: ["src/**"],
    ignores: ["**/*.test.*"],
    rules: {
      "no-restricted-properties": ["error", { object: "Response", property: "json", message: "Safari before 17 doesn't have it." }],
      "no-restricted-syntax": ["error", { selector: "Literal[regex.pattern=/\\(\\?<[=!]/]", message: "Safari before 16.4 can't read a lookbehind." }],
    },
  },
  {
    // shadcn primitives and context modules export hooks/variants alongside components by design.
    files: ["src/components/ui/**", "src/contexts/**"],
    rules: { "react-refresh/only-export-components": "off" },
  },
);
