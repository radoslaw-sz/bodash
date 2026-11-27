import { getCatalog, listPrompts } from "@/lib/gateway"

export const dynamic = "force-dynamic"

export async function GET() {
  return Response.json({ ...(await getCatalog()), prompts: listPrompts() })
}
