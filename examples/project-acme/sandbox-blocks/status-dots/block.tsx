import { Card } from "@bodash/ui/components/card"

const TONE: Record<string, string> = { up: "bg-success", degraded: "bg-warning", down: "bg-destructive", paused: "bg-muted-foreground", pending: "bg-muted" }

/** One dot per monitor, coloured by its status; the name on hover. */
export default function Block({ props, inputs }) {
  const rows = inputs.main?.rows ?? []
  const field = props.statusField ?? "status"
  return (
    <Card className="flex flex-wrap gap-2 p-3">
      {rows.map((r, i) => (
        <span key={r.id ?? i} title={`${r.name}: ${r[field]}`} className={`size-3 rounded-full ${TONE[r[field]] ?? "bg-muted"}`} />
      ))}
    </Card>
  )
}
