import parser from "@typescript-eslint/parser";

export default [
  {
    files: ["src/**/*.{ts,tsx}"],
    languageOptions: { parser, parserOptions: { ecmaVersion: "latest", sourceType: "module" } },
    rules: { "no-debugger": "error", "no-unreachable": "error", "no-duplicate-imports": "error" },
  },
  {
    files: ["src/**/*.mjs", "tests/**/*.mjs", "scripts/**/*.mjs"],
    rules: { "no-debugger": "error", "no-unreachable": "error", "no-duplicate-imports": "error", "no-undef": "error" },
    languageOptions: { globals: { URL: "readonly", console: "readonly", Buffer: "readonly", process: "readonly", window: "readonly", location: "readonly", setTimeout: "readonly", clearTimeout: "readonly" } },
  },
];
