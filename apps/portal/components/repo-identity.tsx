import { cn } from "@devportal/ui/lib/utils"

/*
 * Visual identity of a scanned repository: a stable hue + monogram, reused on the
 * repo tile and on every discovery item it contributed, so provenance is visible
 * at a glance.
 */

// Hues chosen to stay clear of the amber --signal (reserved for "live").
const HUES = [258, 155, 300, 200, 20, 120, 330, 230]

function hash(s: string) {
  let h = 0
  for (const ch of s) h = (h * 31 + ch.charCodeAt(0)) | 0
  return Math.abs(h)
}

export function repoHue(repoId: string) {
  return HUES[hash(repoId) % HUES.length]
}

/** Sets `--repo` (solid) for children; use `bg-(--repo)`, `text-(--repo)`, `border-(--repo)`. */
export function repoStyle(repoId: string): React.CSSProperties {
  return { "--repo": `oklch(0.62 0.13 ${repoHue(repoId)})` } as React.CSSProperties
}

function monogram(name: string) {
  const parts = name.split(/[^a-zA-Z0-9]+/).filter(Boolean)
  const m = parts.length > 1 ? parts[0]!.charAt(0) + parts[1]!.charAt(0) : name.slice(0, 2)
  return m.toUpperCase()
}

export function RepoMark({ repoId, name, size = "md", className }: { repoId: string; name: string; size?: "sm" | "chip" | "md"; className?: string }) {
  return (
    <span
      style={repoStyle(repoId)}
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-md bg-(--repo) font-mono font-semibold text-white",
        size === "md" ? "size-8 text-xs" : size === "chip" ? "size-6 rounded-[5px] text-[10px]" : "size-4 rounded-[4px] text-[8px]",
        className,
      )}
      aria-hidden
    >
      {monogram(name)}
    </span>
  )
}

/** Named chips for up to this many sources; beyond it, overlapping marks + count. */
const NAMED_SOURCES = 3

/** "from ● api ● web" — which repositories an item was discovered in. Compresses when many. */
export function RepoSources({ repos }: { repos: { id: string; name: string }[] }) {
  if (repos.length > NAMED_SOURCES) {
    const shown = repos.slice(0, 8)
    return (
      <span className="inline-flex items-center gap-2" title={repos.map((r) => r.name).join(", ")}>
        <span className="flex items-center">
          {shown.map((r, i) => (
            <RepoMark key={r.id} repoId={r.id} name={r.name} size="sm" className={cn("size-5 rounded-full ring-2 ring-card", i > 0 && "-ml-1.5")} />
          ))}
        </span>
        <span className="text-[11px] font-medium text-muted-foreground">
          {repos.length} repositories
        </span>
      </span>
    )
  }
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      {repos.map((r) => (
        <span key={r.id} style={repoStyle(r.id)} className="inline-flex items-center gap-1 rounded-full border border-(--repo)/40 bg-(--repo)/10 py-0.5 pr-2 pl-0.5 text-[11px] font-medium">
          <RepoMark repoId={r.id} name={r.name} size="sm" className="rounded-full" />
          {r.name}
        </span>
      ))}
    </span>
  )
}
