import { defineConfig } from "vitest/config";

export default defineConfig({
  define: {
    __SAMAWER_API__: JSON.stringify(process.env.SAMAWER_API ?? "")
  },
  test: {
    environment: "node",
    include: ["src/**/*.e2e.ts"],
    testTimeout: 60_000,
    hookTimeout: 30_000
  }
});
