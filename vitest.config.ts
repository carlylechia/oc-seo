import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  test: {
    environment: "node",
    include: ["src/**/*.test.ts", "src/**/__tests__/**/*.test.ts"],
  },
  resolve: {
    // Mirror the `@/*` alias from tsconfig.json so tests import like the app.
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
});