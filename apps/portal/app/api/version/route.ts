import { API_VERSION } from "@bodash/core"

export const dynamic = "force-dynamic"

/** Public: only the API's whole-number version, so a CLI/MCP can check compatibility before it signs in. */
export function GET() {
  return Response.json({ apiVersion: API_VERSION })
}
