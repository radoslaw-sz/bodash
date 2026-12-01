import { summarizeSandboxBlock } from "@bodash/core"
import { demoDenied } from "@/lib/demo"
import { portalUrl } from "@/lib/gateway"
import { getSandboxBlockStore, saveSandboxBlock, sandboxUsage, versionKey } from "@/lib/sandbox"

export const dynamic = "force-dynamic"

/** Sandbox blocks: the newest version of each, with the widgets using any of its versions. */
export async function GET() {
  const [blocks, usage] = await Promise.all([getSandboxBlockStore().list(), sandboxUsage()])
  return Response.json({
    blocks: blocks.map((b) => ({
      ...summarizeSandboxBlock(b),
      usedBy: [...usage].filter(([k]) => k.startsWith(`${b.id}@`)).flatMap(([k, users]) => users.map((u) => ({ ...u, version: Number(k.split("@")[1]) }))),
    })),
  })
}

/** Saves the next version of a block (compiled now; compile errors come back as 422 { errors }). */
export async function POST(req: Request) {
  const denied = demoDenied()
  if (denied) return denied
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null
  if (!body || typeof body !== "object") return Response.json({ errors: ["body: JSON object expected"] }, { status: 400 })
  const { author, ...input } = body as { author?: { name?: string } }
  const result = await saveSandboxBlock(input, { kind: "ai", name: typeof author?.name === "string" ? author.name.slice(0, 100) : undefined })
  if (!("block" in result)) return Response.json({ errors: result.errors }, { status: result.status })
  const b = result.block
  return Response.json(
    {
      block: summarizeSandboxBlock(b),
      key: versionKey(b.id, b.version),
      use: { block: "sandbox", props: { blockId: b.id, version: b.version, props: b.examples[0]?.props ?? {} } },
      url: `${portalUrl()}/api/sandbox-blocks/${b.id}/${b.version}`,
    },
    { status: 201 },
  )
}
