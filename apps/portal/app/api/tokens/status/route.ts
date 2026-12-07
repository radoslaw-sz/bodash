import { NextResponse } from "next/server"
import { getTokenStore } from "@/lib/auth"

export const dynamic = "force-dynamic"

/**
 * Whether a CLI or MCP client already talks to this BoDash: the most recently used token that is not revoked.
 * The first-run screen polls it to stop asking for a token once Claude Code is connected. Admin only
 * (`requiredScope`): token names and times are not for every API token.
 */
export async function GET() {
  const tokens = getTokenStore()
  if (!tokens) return NextResponse.json({ store: false, connected: null })
  const used = (await tokens.list()).filter((t) => !t.revokedAt && t.lastUsedAt).sort((a, b) => b.lastUsedAt!.localeCompare(a.lastUsedAt!))
  const last = used[0]
  return NextResponse.json({ store: true, connected: last ? { name: last.name, lastUsedAt: last.lastUsedAt } : null })
}
