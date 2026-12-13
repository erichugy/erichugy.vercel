import js from "@eslint/js";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTypescript from "eslint-config-next/typescript";

const eslintConfig = [
  {
    ignores: [".next/**", "node_modules/**", ".tmp/**", "dist/**", "coverage/**"],
  },
  js.configs.recommended,
  ...nextVitals,
  ...nextTypescript,
  {
    rules: {
      eqeqeq: ["error", "always"],
      "no-var": "error",
      "prefer-const": "error",
      "object-shorthand": ["error", "always"],
      "no-duplicate-imports": "error",
      "no-console": ["warn", { allow: ["warn", "error"] }],
      "@typescript-eslint/no-unused-vars": [
        "warn",
        {
          argsIgnorePattern: "^_",
          varsIgnorePattern: "^_",
          caughtErrorsIgnorePattern: "^_",
        },
      ],
      "@typescript-eslint/consistent-type-imports": [
        "warn",
        { prefer: "type-imports", fixStyle: "inline-type-imports" },
      ],
      "import/order": [
        "warn",
        {
          groups: [["builtin", "external"], ["internal"], ["parent", "sibling", "index"]],
          "newlines-between": "always",
          alphabetize: { order: "asc", caseInsensitive: true },
        },
      ],
    },
  },
  {
    // useEffect is a last resort: derive during render, react in event handlers,
    // read external stores with useSyncExternalStore, and set up DOM-bound
    // objects in a ref callback that returns its cleanup.
    files: ["src/**/*.{ts,tsx}"],
    ignores: ["src/app/archived/**", "src/app/valentine-card/**"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: [
            {
              name: "react",
              importNames: ["useEffect"],
              message: "Avoid useEffect; see apps/web/AGENTS.md (No useEffect).",
            },
          ],
        },
      ],
      "no-restricted-properties": [
        "error",
        { object: "React", property: "useEffect", message: "Avoid useEffect; see apps/web/AGENTS.md (No useEffect)." },
      ],
    },
  },
];

export default eslintConfig;
