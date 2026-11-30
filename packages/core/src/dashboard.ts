import { z } from "zod"

/**
 * The main dashboard: cards (short versions of views) on a 12-column grid.
 * Positions are in grid units; the Portal stores the widest layout only and
 * smaller breakpoints are derived from it.
 */
export const DASHBOARD_COLS = 12

export const DashboardItemSchema = z.object({
  viewId: z.string().min(1).describe("Id of a saved view whose card is shown"),
  x: z.number().int().min(0).max(DASHBOARD_COLS - 1),
  y: z.number().int().min(0),
  w: z.number().int().min(1).max(DASHBOARD_COLS),
  h: z.number().int().min(1).max(24),
})

export const DashboardSchema = z.object({ items: z.array(DashboardItemSchema) })

export type DashboardItem = z.infer<typeof DashboardItemSchema>
export type Dashboard = z.infer<typeof DashboardSchema>

const overlaps = (a: Omit<DashboardItem, "viewId">, b: Omit<DashboardItem, "viewId">) =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h

/** Adds (or moves) a card to the first free slot, scanning rows top to bottom. */
export function appendItem(items: DashboardItem[], viewId: string, size: { w: number; h: number }): DashboardItem[] {
  const rest = items.filter((i) => i.viewId !== viewId)
  const w = Math.min(size.w, DASHBOARD_COLS)
  for (let y = 0; ; y++) {
    for (let x = 0; x + w <= DASHBOARD_COLS; x++) {
      const slot = { x, y, w, h: size.h }
      if (!rest.some((i) => overlaps(slot, i))) return [...rest, { viewId, ...slot }]
    }
  }
}
