import { getCatalog, listPrompts } from "@/lib/gateway"
import pkg from "../../../package.json"

export const dynamic = "force-dynamic"

/** The catalog, the Portal's version and the view contract's fingerprint (MCP servers compare it with the schema they were built with). */
export async function GET() {
  return Response.json({ ...(await getCatalog()), version: pkg.version, prompts: listPrompts() })
}
