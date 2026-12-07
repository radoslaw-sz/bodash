import { defineConfig } from "tsup"

/**
 * The npm package: BoDash's internal packages (@bodash/core) are bundled in — only the public
 * contract ships, and an extension depends on nothing it could see changing. zod, esbuild
 * (`./build`) and vitest (`./testing`) stay real dependencies.
 */
export default defineConfig({
  entry: { index: "src/index.ts", testing: "src/testing.ts", build: "src/build.ts" },
  format: ["esm"],
  platform: "node",
  target: "node20",
  // Types of the internal packages are inlined too (paths in tsconfig.build.json): the package names no @bodash/* module.
  tsconfig: "tsconfig.build.json",
  dts: { resolve: true },
  noExternal: [/^@bodash\//],
  external: ["zod", "esbuild", "vitest", "react"],
  clean: true,
  treeshake: true,
})
