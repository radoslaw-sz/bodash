import { handleInputQuery } from "@/lib/input-query"

export const dynamic = "force-dynamic"

/** portal.query from a sandbox frame (through its host): the widget's own inputs, another range ≤ 90 days. Same as /api/blocks/query. */
export async function POST(req: Request) {
  return handleInputQuery(req)
}
