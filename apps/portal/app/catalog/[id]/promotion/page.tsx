import { notFound } from "next/navigation"
import { WidgetFrame } from "@bodash/ui-blocks"
import { PageHeader } from "@/components/page-header"
import { blocks } from "@/lib/plugins"
import { promotionPairs } from "@/lib/promotion"
import { sandboxEnv } from "@/lib/sandbox"

export const dynamic = "force-dynamic"

/**
 * Review of a promotion: each example of each sandbox version the catalog
 * block replaces, rendered in its frame and as the catalog block — same
 * props, same rows. scripts/promotion-shots.mjs captures every pair for the
 * pull request.
 */
export default async function PromotionPage(props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params
  const found = await promotionPairs(id)
  if (!found) notFound()
  const block = blocks.get(id)!
  return (
    <>
      <PageHeader
        title={`Promotion: ${found.from} → ${id}`}
        description={`Sandbox block "${found.from}" (left, in its frame) and catalog block "${id}" (right) with the same props and rows, for every example of every promoted version.`}
      />
      <div className="space-y-8 p-6">
        {found.pairs.map((p) => {
          const main = p.inputs.main ?? { rows: [], shape: "list" as const }
          const key = `v${p.version}-${p.example}`
          return (
            <section key={key} data-promotion-pair={`v${p.version}-${found.pairs.filter((q) => q.version === p.version).indexOf(p)}`} className="space-y-2">
              <h2 className="text-sm font-medium">
                v{p.version} · {p.example}
              </h2>
              {p.missing ? (
                <p className="text-sm text-destructive">Version {p.version} of &quot;{found.from}&quot; is not in this instance&apos;s store.</p>
              ) : (
                <div className="grid grid-cols-2 gap-4">
                  <div className="grid grid-cols-12 gap-3" data-side="sandbox">
                    <WidgetFrame widget={{ ...p.sandbox, title: "Sandbox", layout: { w: 12 } }} block={blocks.get("sandbox")} data={[]} inputs={p.inputs} env={{ sandbox: sandboxEnv() }} />
                  </div>
                  <div className="grid grid-cols-12 gap-3" data-side="catalog">
                    <WidgetFrame
                      widget={{ ...p.catalog, title: "Catalog", layout: { w: 12 } }}
                      block={block}
                      data={main.shape === "list" ? (main.rows as never[]) : []}
                      shape={main.shape}
                      rows={main.rows}
                      inputs={block.manifest.inputs ? p.inputs : undefined}
                      env={{}}
                    />
                  </div>
                </div>
              )}
            </section>
          )
        })}
      </div>
    </>
  )
}
