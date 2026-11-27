import { getCatalog } from "@/lib/gateway"

export const dynamic = "force-dynamic"

/** Raw JSON Schema of ScanResult — used by `devportal scan` (claude -p --json-schema). */
export async function GET() {
  return Response.json((await getCatalog()).schemas.scanResult)
}
