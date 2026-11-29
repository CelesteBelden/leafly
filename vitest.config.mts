import os from "node:os";
import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "src") } },
  test: {
    environment: "node",
    // Tests must never read or write the owner's real data/ (docs/adr/0007).
    env: { LEAFLY_DATA_DIR: path.join(os.tmpdir(), "leafly-test-data") },
    include: ["src/**/*.test.ts"],
    testTimeout: 20_000,
    // Each test file boots its own PGlite (WASM + migrations) in beforeAll, which is slow when
    // many files start at once. A longer hook timeout and fewer parallel workers keep it reliable.
    hookTimeout: 60_000,
    maxWorkers: 4,
  },
});
