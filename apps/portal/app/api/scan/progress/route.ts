import { demoDenied } from "@/lib/demo"
import { reportScanProgress, store } from "@/lib/gateway"

export const dynamic = "force-dynamic"

/** Progress of the last scan run per repo. */
export async function GET() {
  return Response.json({ progress: await store.progress.list() })
}

/** Report a progress event (ScanProgressEvent) while scanning. 422 with fixable errors when invalid. */
export async function POST(req: Request) {
  const denied = demoDenied()
  if (denied) return denied
  const body = await req.json().catch(() => undefined)
  if (body === undefined) return Response.json({ ok: false, errors: ["body must be JSON"] }, { status: 400 })
  const result = await reportScanProgress(body)
  return Response.json(result, { status: result.ok ? 201 : 422 })
}
