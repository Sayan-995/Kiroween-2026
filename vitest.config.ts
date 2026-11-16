import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["{packages,modules,tools,examples,whiteboard/packages}/*/src/**/*.test.ts"],
  },
});
