import path from "node:path"
import { defineConfig } from "vitest/config"

export default defineConfig({
  resolve: { alias: { "@bodash/ui": path.resolve(import.meta.dirname, "../../packages/ui/src"), "@": import.meta.dirname } },
  test: { include: ["lib/**/*.test.ts"] },
})
