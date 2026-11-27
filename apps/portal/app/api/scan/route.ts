import { ZodError } from "zod"
import { portalUrl, store } from "@/lib/gateway"

export const dynamic = "force-dynamic"

export async function GET() {
  return Response.json({ scan: await store.getScan() })
}

export async function POST(req: Request) {
  try {
    const scan = await store.saveScan(await req.json())
    return Response.json({ scan, onboardingUrl: `${portalUrl()}/onboarding` }, { status: 201 })
  } catch (err) {
    const errors = err instanceof ZodError ? err.issues.map((i) => `${i.path.join(".")}: ${i.message}`) : [(err as Error).message]
    return Response.json({ errors }, { status: 422 })
  }
}
