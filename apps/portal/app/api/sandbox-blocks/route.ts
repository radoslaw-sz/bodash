import { summarizeSandboxBlock } from "@bodash/core"
import { recordAudit, writerOf } from "@/lib/auth"
import { demoDenied } from "@/lib/demo"
import { portalUrl } from "@/lib/gateway"
import { getSandboxBlockStore, promotionNote, promotionsOf, saveSandboxBlock, sandboxUsage, versionKey } from "@/lib/sandbox"

export const dynamic = "force-dynamic"

/**
 * Sandbox blocks: the newest version of each, with the widgets using any of
 * its versions, and the catalog blocks promoted from it (`promotions`;
 * `promotedTo` when the newest version is one of them).
 */
export async function GET() {
  const [blocks, usage] = await Promise.all([getSandboxBlockStore().list(), sandboxUsage()])
  return Response.json({
    blocks: blocks.map((b) => ({
      ...summarizeSandboxBlock(b),
      ...promotionNote(b.id, b.version),
      ...(promotionsOf(b.id).length && { promotions: promotionsOf(b.id) }),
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
  await recordAudit(await writerOf(req), "sandbox.save", versionKey(b.id, b.version))
  const promoted = promotionsOf(b.id)
  return Response.json(
    {
      block: summarizeSandboxBlock(b),
      ...(promoted.length && {
        warnings: promoted.map(
          (p) => `"${b.id}" is in the catalog as block "${p.block}" (promoted from v${p.versions.join(", v")}): prefer { block: "${p.block}" } in widgets; this new version stays a sandbox block until promoted`,
        ),
      }),
      key: versionKey(b.id, b.version),
      use: { block: "sandbox", props: { blockId: b.id, version: b.version, props: b.examples[0]?.props ?? {} } },
      url: `${portalUrl()}/api/sandbox-blocks/${b.id}/${b.version}`,
    },
    { status: 201 },
  )
}
