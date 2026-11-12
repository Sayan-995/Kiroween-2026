import { defineConfig } from "vitest/config";
export default defineConfig({
  test: {
    include: [
      "{packages,modules,tools,examples}/*/src/**/*.test.ts",
      "whiteboard/**/*.{test,spec}.ts",
    ],
  },
});
