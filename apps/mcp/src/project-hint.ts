import { readFileSync } from "node:fs"
import path from "node:path"

/**
 * build-connector for `<namespace>.<name>` is written in the user's BoDash project. BoDash may run on a server
 * and cannot know where that project is on this computer; this MCP server can: `bodash mcp` passes the project
 * dir of its login (BODASH_PROJECT_DIR). The line is added only when that project's bodash.ext.json has the
 * id's namespace, so a connector never lands in another project. Otherwise the prompt asks the user.
 */
export function projectHint(name: string, args: Record<string, string | undefined> | undefined, dir: string | undefined, readNamespace = namespaceOf): string | undefined {
  if (name !== "build-connector" || !dir) return undefined
  const id = args?.id?.trim() ?? ""
  const dot = id.indexOf(".")
  if (dot < 1) return undefined
  if (readNamespace(dir) !== id.slice(0, dot)) return undefined
  return `\n\n---\nThe user's BoDash project on this computer (namespace \`${id.slice(0, dot)}\`): \`${dir}\`. Work there, even if it is not the current directory.`
}

function namespaceOf(dir: string): string | undefined {
  try {
    const raw = JSON.parse(readFileSync(path.join(dir, "bodash.ext.json"), "utf8")) as { namespace?: unknown }
    return typeof raw.namespace === "string" ? raw.namespace : undefined
  } catch {
    return undefined
  }
}
