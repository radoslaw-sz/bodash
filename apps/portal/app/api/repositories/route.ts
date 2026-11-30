import { listRepositories } from "@/lib/gateway"

export const dynamic = "force-dynamic"

/** Scanned repositories with per-connector identifiers — the ids widgets use in source.scope.repo. */
export async function GET() {
  return Response.json({ repositories: await listRepositories() })
}
