// Bundles the CLI (and the MCP server inside it) into one file: dist/bodash.mjs.
// Used for the npm package and for the CLI shipped inside the image.
import { readFileSync } from "node:fs"
import { build } from "esbuild"

const { version } = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"))

await build({
  entryPoints: [new URL("../src/index.ts", import.meta.url).pathname],
  outfile: new URL("../dist/bodash.mjs", import.meta.url).pathname,
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node20",
  external: ["pg-native"],
  define: { __BODASH_CLI_VERSION__: JSON.stringify(version) },
  banner: { js: "#!/usr/bin/env node\nimport { createRequire as __bodashCreateRequire } from 'node:module'; const require = __bodashCreateRequire(import.meta.url);" },
  logLevel: "info",
})
