import { getDiscovery } from "@/lib/gateway"

export const dynamic = "force-dynamic"

/** All scans merged per connector: connected / available / proposed / unsupported. */
export async function GET() {
  const { discovery } = await getDiscovery()
  return Response.json(discovery)
}
