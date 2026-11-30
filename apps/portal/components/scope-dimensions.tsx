"use client"

import { useEffect, useRef, useState } from "react"
import { isChoosable, scopeKey, type Scope, type ScopeDimensionChoice } from "@bodash/core"
import { loadDimensionChoice } from "@/app/actions"
import { RepoChecklist } from "@/components/repo-checklist"

type Picks = Record<string, Set<string>>

const picksFor = (d: ScopeDimensionChoice, value: Scope[string] | undefined) => {
  const all = d.values.map((v) => v.id)
  return new Set(!value || value === "*" ? all : value.filter((id) => all.includes(id)))
}

const initialPicks = (dimensions: ScopeDimensionChoice[], scope: Scope | undefined): Picks =>
  Object.fromEntries(dimensions.map((d) => [d.id, picksFor(d, scope?.[d.id])]))

/**
 * Selection per scope dimension. Only choosable dimensions (2+ values) are
 * shown and saved; every value checked = "*" (values added later join too).
 * Dependent dimensions (`dependsOn`, e.g. workflows of the picked repositories)
 * reload their values from the server when what they depend on changes.
 */
export function useDimensionPicks(initial: ScopeDimensionChoice[], scope?: Scope) {
  const [dimensions, setDimensions] = useState(initial)
  const [picks, setPicks] = useState<Picks>(() => initialPicks(initial, scope))
  const [loading, setLoading] = useState<string[]>([])
  const shown = dimensions.filter(isChoosable)

  const toScope = (p: Picks = picks, dims: ScopeDimensionChoice[] = dimensions): Scope =>
    Object.fromEntries(
      dims.filter(isChoosable).map((d) => [d.id, p[d.id]!.size === d.values.length ? "*" : d.values.filter((v) => p[d.id]!.has(v.id)).map((v) => v.id)]),
    )

  // Cascade: reload a dependent dimension when the dimensions it depends on change.
  const current = toScope()
  const parentsKey = (d: ScopeDimensionChoice) => scopeKey(Object.fromEntries((d.dependsOn ?? []).map((p) => [p, current[p] ?? "*"])))
  const keys = dimensions.filter((d) => d.dependsOn?.length).map((d) => `${d.id}|${parentsKey(d)}`)
  const lastKeys = useRef(keys)
  useEffect(() => {
    const changed = dimensions.filter((d) => d.dependsOn?.length && !lastKeys.current.includes(`${d.id}|${parentsKey(d)}`))
    lastKeys.current = keys
    for (const d of changed) {
      setLoading((l) => [...l, d.id])
      void loadDimensionChoice(d.id, Object.fromEntries((d.dependsOn ?? []).map((p) => [p, current[p] ?? "*"])))
        .then((next) => {
          if (!next) return
          setDimensions((ds) => ds.map((x) => (x.id === d.id ? next : x)))
          // Keep picks that still exist; "everything" stays everything.
          setPicks((p) => {
            const before = p[d.id]!
            const wasAll = before.size === d.values.length
            return { ...p, [d.id]: wasAll ? new Set(next.values.map((v) => v.id)) : new Set(next.values.map((v) => v.id).filter((id) => before.has(id))) }
          })
        })
        .finally(() => setLoading((l) => l.filter((x) => x !== d.id)))
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [keys.join(";")])

  return {
    picks,
    shown,
    loading,
    set: (dim: string, next: Set<string>) => setPicks((p) => ({ ...p, [dim]: next })),
    reset: (s?: Scope) => {
      setDimensions(initial)
      setPicks(initialPicks(initial, s))
    },
    toScope,
    /** A shown dimension with nothing checked. */
    empty: shown.find((d) => !picks[d.id]!.size),
  }
}

/** One checklist per choosable dimension, each with its label and "x of n". */
export function DimensionSections({
  picks,
  shown,
  set,
  loading = [],
  framed,
}: Pick<ReturnType<typeof useDimensionPicks>, "picks" | "shown" | "set"> & { loading?: string[]; framed?: boolean }) {
  return shown.map((d) => {
    const picked = picks[d.id]!
    return (
      <section key={d.id} className="space-y-2" aria-busy={loading.includes(d.id)}>
        <h3 className="flex items-baseline justify-between text-sm font-medium">
          {d.label}
          <span className="text-xs font-normal text-muted-foreground tabular-nums">
            {loading.includes(d.id) ? "updating…" : picked.size === d.values.length ? "All" : `${picked.size} of ${d.values.length}`}
          </span>
        </h3>
        <RepoChecklist
          repos={d.values}
          picked={picked}
          onChange={(next) => set(d.id, next)}
          allLabel={d.allLabel}
          repoMarks={d.id === "repo"}
          noun={d.label.toLowerCase()}
          className={framed ? "overflow-hidden rounded-lg border" : undefined}
        />
      </section>
    )
  })
}

/** Dimensions with a single value, as a one-liner ("Repositories: shop · Accounts: GitHub"). */
export function fixedScopeSummary(dimensions: ScopeDimensionChoice[]): string | undefined {
  const fixed = dimensions.filter((d) => d.values.length === 1).map((d) => `${d.label}: ${d.values[0]!.name}`)
  return fixed.length ? fixed.join(" · ") : undefined
}
