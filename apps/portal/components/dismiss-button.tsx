import { EyeOff, Undo2 } from "lucide-react"
import { Button } from "@bodash/ui/components/button"
import { setDismissed } from "@/app/actions"
import { canEdit } from "@/lib/permissions"

/** Hide a suggestion (integration or view template) so discovery stops proposing it — or bring it back. */
export async function DismissButton({ kind, id, restore, label }: { kind: "integrations" | "views"; id: string; restore?: boolean; label?: string }) {
  if (!(await canEdit())) return null
  return (
    <form action={setDismissed}>
      <input type="hidden" name="kind" value={kind} />
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="dismissed" value={restore ? "0" : "1"} />
      <Button type="submit" size="sm" variant="ghost" className="text-muted-foreground" title={restore ? "Show this suggestion again" : "Hide — it will not be suggested again"}>
        {restore ? <Undo2 data-icon="inline-start" /> : <EyeOff data-icon="inline-start" />}
        {label ?? (restore ? "Restore" : "Hide")}
      </Button>
    </form>
  )
}

/** "3 hidden · restore" footer listing dismissed suggestions. */
export function HiddenSuggestions({ kind, items }: { kind: "integrations" | "views"; items: { id: string; name: string }[] }) {
  if (!items.length) return null
  return (
    <details className="text-sm text-muted-foreground">
      <summary className="cursor-pointer">
        {items.length} hidden {kind === "views" ? (items.length === 1 ? "view" : "views") : items.length === 1 ? "integration" : "integrations"}
      </summary>
      <ul className="mt-2 space-y-1">
        {items.map((i) => (
          <li key={i.id} className="flex items-center justify-between gap-2 rounded-md border bg-card px-3 py-1">
            <span>{i.name}</span>
            <DismissButton kind={kind} id={i.id} restore />
          </li>
        ))}
      </ul>
    </details>
  )
}
