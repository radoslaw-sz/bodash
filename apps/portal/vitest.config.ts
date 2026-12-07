import path from "node:path"
import { defineConfig } from "vitest/config"

export default defineConfig({
  // server-only throws outside React Server Components; tests run the server modules directly.
  resolve: { alias: { "@bodash/ui": path.resolve(import.meta.dirname, "../../packages/ui/src"), "@": import.meta.dirname, "server-only": path.resolve(import.meta.dirname, "node_modules/server-only/empty.js") } },
  test: { include: ["lib/**/*.test.ts"] },
})
