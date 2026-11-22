import js from "@eslint/js";
import tseslint from "typescript-eslint";

export default tseslint.config(
  // game2 is a separate workspace with its own ESLint config and `pnpm lint`.
  { ignores: ["**/dist/**", "**/node_modules/**", "game2/**"] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    rules: {
      // Principle: no module-level mutable singletons; state is injected per room.
      "no-var": "error",
      "prefer-const": "error",
      "@typescript-eslint/consistent-type-imports": "error",
    },
  },
);
