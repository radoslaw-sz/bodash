import { z } from "zod"

/**
 * The main dashboard: cards (short versions of views) on a 12-column grid.
 * Positions are in grid units; the Portal stores the widest layout only and
 * smaller breakpoints are derived from it.
 */
export const DASHBOARD_COLS = 12

export const DashboardItemSchema = z.object({
  viewId: z.string().min(1).describe("Id of a saved view whose card is shown"),
  cardId: z.string().min(1).optional().describe("Which of the view's cards (view.cards[].id); omitted = the view's first card"),
  x: z.number().int().min(0).max(DASHBOARD_COLS - 1),
  y: z.number().int().min(0),
  w: z.number().int().min(1).max(DASHBOARD_COLS),
  h: z.number().int().min(1).max(24),
})

export const DashboardSchema = z.object({ items: z.array(DashboardItemSchema) })

export type DashboardItem = z.infer<typeof DashboardItemSchema>
export type Dashboard = z.infer<typeof DashboardSchema>

type Box = Pick<DashboardItem, "x" | "y" | "w" | "h">

const overlaps = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h

/** Stable key of a card on the dashboard (view and card ids are kebab-case, so "/" is a safe separator). */
export const cardKey = (i: { viewId: string; cardId?: string }) => `${i.viewId}/${i.cardId ?? ""}`

export function parseCardKey(key: string): { viewId: string; cardId?: string } {
  const at = key.indexOf("/")
  if (at < 0) return { viewId: key }
  const cardId = key.slice(at + 1)
  return { viewId: key.slice(0, at), ...(cardId ? { cardId } : {}) }
}

/** Adds (or moves) a card to the first free slot, scanning rows top to bottom. */
export function appendItem(items: DashboardItem[], card: { viewId: string; cardId: string }, size: { w: number; h: number }): DashboardItem[] {
  const rest = items.filter((i) => cardKey(i) !== cardKey(card))
  const w = Math.min(size.w, DASHBOARD_COLS)
  for (let y = 0; ; y++) {
    for (let x = 0; x + w <= DASHBOARD_COLS; x++) {
      const slot = { x, y, w, h: size.h }
      if (!rest.some((i) => overlaps(slot, i))) return [...rest, { ...card, ...slot }]
    }
  }
}
