import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "src") } },
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
    testTimeout: 20_000,
    // Each test file boots its own PGlite (WASM + migrations) in beforeAll, which is slow when
    // many files start at once. A longer hook timeout and fewer parallel workers keep it reliable.
    hookTimeout: 60_000,
    maxWorkers: 4,
  },
});
