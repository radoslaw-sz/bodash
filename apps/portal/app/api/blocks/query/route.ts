import { handleInputQuery } from "@/lib/input-query"

export const dynamic = "force-dynamic"

/** A block re-reads one of its widget's own inputs with another range (≤ 90 days): useInputQuery in catalog blocks with `query`. */
export async function POST(req: Request) {
  return handleInputQuery(req)
}
