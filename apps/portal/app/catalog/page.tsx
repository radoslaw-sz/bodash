import Link from "next/link"
import { Blocks, ChevronRight, MessageSquareText } from "lucide-react"
import { Badge } from "@bodash/ui/components/badge"
import { WidgetFrame } from "@bodash/ui-blocks"
import { AiText, summaryOf } from "@/components/ai-text"
import { CopyPromptButton } from "@/components/copy-prompt-button"
import { PageHeader } from "@/components/page-header"
import { blockExamples, getCatalog, listPrompts } from "@/lib/gateway"
import { blocks as blockRegistry } from "@/lib/plugins"

/**
 * What an AI agent sees through list_catalog, in two categories (`?tab=`):
 * UI blocks (each rendered with sample data) and prompts.
 */
export default async function CatalogPage(props: PageProps<"/catalog">) {
  const { tab: raw } = await props.searchParams
  const tab = raw === "prompts" ? "prompts" : "blocks"
  const catalog = await getCatalog()
  const prompts = listPrompts()
  const exampleOf = new Map(
    tab === "blocks"
      ? (await blockExamples(catalog)).map((e) => [e.blockId, e])
      : []
  )
  const categories = [
    {
      id: "blocks",
      label: "UI Blocks",
      icon: Blocks,
      count: catalog.blocks.length,
    },
    {
      id: "prompts",
      label: "Prompts",
      icon: MessageSquareText,
      count: prompts.length,
    },
  ]

  return (
    <>
      <PageHeader
        title="Catalog"
        description="The blocks and prompts your AI agent can use."
      />
      <nav aria-label="Catalog categories" className="px-6 pt-4">
        <div className="inline-flex rounded-lg bg-muted p-1">
          {categories.map(({ id, label, icon: Icon, count }) => (
            <Link
              key={id}
              href={`/catalog?tab=${id}`}
              aria-current={tab === id ? "page" : undefined}
              className="inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground aria-[current=page]:bg-background aria-[current=page]:text-foreground aria-[current=page]:shadow-sm"
            >
              <Icon className="size-4" /> {label}
              <span className="text-xs text-muted-foreground tabular-nums">
                {count}
              </span>
            </Link>
          ))}
        </div>
      </nav>

      <div className="max-w-6xl p-6">
        {tab === "blocks" ? (
          // A list of titles with subtitles; a block opens to its sample render.
          <section className="divide-y overflow-hidden rounded-xl border bg-card">
            {catalog.blocks.map((b) => {
              const example = exampleOf.get(b.id)
              return (
                <details key={b.id} className="group">
                  <summary className="flex cursor-pointer list-none items-start gap-3 px-4 py-3 hover:bg-muted/40 [&::-webkit-details-marker]:hidden">
                    <ChevronRight className="mt-0.5 size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-90" />
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-medium">{b.title}</span>
                        <code className="text-xs text-muted-foreground">
                          {b.id}
                        </code>
                      </div>
                      <p className="text-sm text-muted-foreground">
                        <AiText text={summaryOf(b.description)} />
                      </p>
                    </div>
                    <span className="hidden shrink-0 flex-wrap justify-end gap-1 sm:flex">
                      {(b.accepts === "any"
                        ? ["any entity"]
                        : b.accepts.length
                          ? b.accepts
                          : ["no data"]
                      ).map((a) => (
                        <Badge
                          key={a}
                          variant="secondary"
                          className="font-normal"
                        >
                          {a}
                        </Badge>
                      ))}
                    </span>
                  </summary>
                  <div className="space-y-3 border-t bg-muted/20 px-4 py-4 sm:pl-11">
                    <div className="max-w-3xl space-y-1 text-sm">
                      <p className="text-xs font-medium text-muted-foreground">What your AI agent reads</p>
                      <p><AiText text={b.description} /></p>
                    </div>
                    {example && (
                      <>
                        <p className="text-xs text-muted-foreground">
                          Sample data
                          {example.template && (
                            <>
                              {" "}
                              · from{" "}
                              <Link
                                className="underline"
                                href={`/views/${example.template.id}`}
                              >
                                {example.template.title}
                              </Link>
                            </>
                          )}
                          {example.resolved.widget.source && (
                            <code className="ml-1">
                              {example.resolved.widget.source.connector}/
                              {example.resolved.widget.source.resource}
                            </code>
                          )}
                        </p>
                        <div className="grid grid-cols-12 gap-3">
                          <WidgetFrame
                            widget={example.resolved.widget}
                            block={blockRegistry.get(b.id)}
                            data={example.resolved.data}
                            shape={example.resolved.shape}
                            rows={example.resolved.rows}
                            truncated={example.resolved.truncated}
                            inputs={example.resolved.inputs}
                            error={example.resolved.error}
                          />
                        </div>
                      </>
                    )}
                    <details className="text-xs">
                      <summary className="cursor-pointer text-muted-foreground hover:text-foreground">
                        Props schema
                      </summary>
                      <pre className="mt-2 max-h-64 overflow-auto rounded bg-muted p-2 text-xs">
                        {JSON.stringify(b.propsSchema, null, 2)}
                      </pre>
                    </details>
                  </div>
                </details>
              )
            })}
          </section>
        ) : (
          <section className="space-y-2">
            {prompts.map((p) => (
              <article
                key={p.name}
                className="space-y-1.5 rounded-xl border bg-card p-4"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <Link
                    href={`/prompts/${p.name}`}
                    className="font-mono text-sm font-medium hover:underline"
                  >
                    {p.name}
                  </Link>
                  <span className="ml-auto">
                    <CopyPromptButton name={p.name} />
                  </span>
                  {p.args.map((a) => (
                    <Badge
                      key={a.name}
                      variant="outline"
                      className="font-mono text-xs font-normal"
                      title={a.description}
                    >
                      {a.name}
                      {a.required ? "" : "?"}
                    </Badge>
                  ))}
                </div>
                <p className="text-sm text-muted-foreground"><AiText text={p.description} /></p>
              </article>
            ))}
          </section>
        )}
      </div>
    </>
  )
}
