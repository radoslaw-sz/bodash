import { CopyButton } from "@/components/copy-button"

/** Shell/slash commands, one per line, each with its own copy button. */
export function Code({ children, spaced }: { children: string | string[]; spaced?: boolean }) {
  const lines = (Array.isArray(children) ? children.join("") : children).split("\n")
  return (
    <div className={spaced ? "space-y-2 font-mono text-xs" : "divide-y divide-border/60 rounded-md bg-muted font-mono text-xs"}>
      {lines.map((line, i) => (
        <div key={i} className={spaced ? "flex items-center gap-2 rounded-md bg-muted py-1.5 pr-1 pl-3" : "flex items-center gap-2 py-1 pr-1 pl-3"}>
          <code className="min-w-0 flex-1 whitespace-pre-wrap break-all">{line}</code>
          <CopyButton value={line} />
        </div>
      ))}
    </div>
  )
}
