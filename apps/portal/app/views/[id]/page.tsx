import { notFound } from "next/navigation"
import { Trash2 } from "lucide-react"
import { Badge } from "@devportal/ui/components/badge"
import { Button } from "@devportal/ui/components/button"
import { WidgetFrame } from "@devportal/ui-blocks"
import { PageHeader } from "@/components/page-header"
import { deleteView } from "@/app/actions"
import { getView, resolveWidgets } from "@/lib/gateway"
import { blocks, connectors } from "@/lib/plugins"

export default async function ViewPage(props: PageProps<"/views/[id]">) {
  const { id } = await props.params
  const view = await getView(id)
  if (!view) notFound()
  const resolved = await resolveWidgets(view)

  return (
    <>
      <PageHeader
        title={view.title}
        description={view.description}
        actions={
          <>
            <Badge variant="outline" className="self-center">by {view.createdBy}</Badge>
            <form action={deleteView}>
              <input type="hidden" name="viewId" value={view.id} />
              <Button variant="ghost" size="icon" type="submit" aria-label="Delete view">
                <Trash2 />
              </Button>
            </form>
          </>
        }
      />
      <div className="grid grid-cols-12 gap-4 p-6">
        {resolved.map(({ widget, data, error, mode }) => {
          const connector = widget.source && connectors.get(widget.source.connector)
          return (
            <WidgetFrame
              key={widget.id}
              widget={widget}
              block={blocks.get(widget.block)}
              data={data}
              error={error}
              meta={
                connector && (
                  <span className="text-xs text-muted-foreground">
                    {connector.manifest.name}
                    {mode === "mock" && " · mock"}
                  </span>
                )
              }
            />
          )
        })}
      </div>
    </>
  )
}
