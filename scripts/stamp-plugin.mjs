// Pins the Claude Code plugin to the release: its MCP server is `npx @bodash-app/cli@<version> mcp`
// and its manifest carries the same version. Run by `pnpm version-packages`, so the release
// PR holds the stamped files and an install from that tag never gets a client of another version.
import { readFileSync, writeFileSync } from "node:fs"

const root = new URL("../", import.meta.url)
const { version } = JSON.parse(readFileSync(new URL("apps/cli/package.json", root), "utf8"))

const mcpPath = new URL("plugins/bodash/.mcp.json", root)
const mcp = readFileSync(mcpPath, "utf8").replace(/@bodash-app\/cli@\$\{BODASH_CLI_VERSION:-[^}]*\}/, `@bodash-app/cli@\${BODASH_CLI_VERSION:-${version}}`)
writeFileSync(mcpPath, mcp)

const manifestPath = new URL("plugins/bodash/.claude-plugin/plugin.json", root)
const manifest = JSON.parse(readFileSync(manifestPath, "utf8"))
manifest.version = version
writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + "\n")

console.log(`plugin pinned to @bodash-app/cli@${version}`)
