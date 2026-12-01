import { defineConfig } from "vitest/config"

export default defineConfig({
  esbuild: { jsx: "automatic" },
  test: { include: ["src/**/*.test.ts", "e2e/**/*.test.ts"], testTimeout: 60_000, hookTimeout: 60_000 },
})
