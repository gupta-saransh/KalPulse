import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // The default mode sometimes fails to start on Windows.
    pool: "threads",
    projects: [
      { test: { name: "unit", include: ["tests/unit/**/*.test.ts"], environment: "node" } },
      {
        test: {
          name: "db",
          include: ["tests/db/**/*.test.ts"],
          environment: "node",
          testTimeout: 20_000,
          hookTimeout: 40_000,
        },
      },
    ],
  },
});
