import { store } from "@/lib/gateway"

export const dynamic = "force-dynamic"

export async function GET() {
  return Response.json({ scans: await store.scans.list() })
}
