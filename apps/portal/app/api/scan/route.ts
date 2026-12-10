import { recordAudit, writerOf } from "@/lib/auth"
import { demoDenied } from "@/lib/demo"
import { store, submitScan } from "@/lib/gateway"

export const dynamic = "force-dynamic"

/** Latest scan (any repo). Kept for backwards compatibility — use /api/scans. */
export async function GET() {
  const [scan] = await store.scans.list()
  return Response.json({ scan: scan ?? null })
}

/** Submit a ScanResult (upsert by repo.id). 422 with fixable errors when invalid. */
export async function POST(req: Request) {
  const denied = demoDenied()
  if (denied) return denied
  const body = await req.json().catch(() => undefined)
  if (body === undefined) return Response.json({ ok: false, errors: ["body must be JSON"] }, { status: 400 })
  const result = await submitScan(body)
  // `ok` means the body passed the schema, so it names its repository.
  if (result.ok) await recordAudit(await writerOf(req), "scan.submit", (body as { repo: { id: string } }).repo.id)
  return Response.json(result, { status: result.ok ? 201 : 422 })
}
