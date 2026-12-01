"use client"

import { useEffect, useMemo, useReducer, useRef } from "react"
import { Responsive, useContainerWidth, verticalCompactor, type Layout, type LayoutItem } from "react-grid-layout"
import "react-grid-layout/css/styles.css"
import { cardKey, parseCardKey, type DashboardItem } from "@bodash/core"
import { saveDashboardLayout } from "@/app/actions"

const BREAKPOINTS = { lg: 1024, md: 640, sm: 0 }
const COLS = { lg: 12, md: 6, sm: 1 }
export const ROW_HEIGHT = 80

const toLayout = (items: DashboardItem[]): LayoutItem[] => items.map((item) => ({ i: cardKey(item), x: item.x, y: item.y, w: item.w, h: item.h, minW: 2, minH: 2 }))
const toItems = (layout: Layout): DashboardItem[] => layout.map(({ i, x, y, w, h }) => ({ ...parseCardKey(i), x, y, w, h }))
const key = (items: DashboardItem[]) => JSON.stringify([...items].sort((a, b) => cardKey(a).localeCompare(cardKey(b))))

/**
 * The main dashboard: cards rendered on the server (children keyed by `cardKey`)
 * placed on a draggable / resizable grid. Only the 12-column layout is stored;
 * narrower screens derive theirs from it and never overwrite it.
 */
export function DashboardGrid({ items, children, readOnly }: { items: DashboardItem[]; children: React.ReactNode; readOnly?: boolean }) {
  const { width, containerRef, mounted } = useContainerWidth()
  const layouts = useMemo(() => ({ lg: toLayout(items) }), [items])
  const breakpoint = useRef<string>("lg")
  const saved = useRef(key(items))
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  // react-grid-layout 2.3 memoizes GridItem on x/y/w/h + callback identity, while the
  // pixel position during drag/resize lives in a ref — so the item only repaints when
  // it crosses a grid cell (jumpy). Re-rendering with fresh callbacks on every move
  // makes it follow the pointer; the cards themselves are stable elements and bail out.
  const [, repaint] = useReducer((n: number) => n + 1, 0)

  useEffect(() => {
    saved.current = key(items)
  }, [items])
  useEffect(() => () => clearTimeout(timer.current), [])

  const onLayoutChange = (layout: Layout) => {
    if (readOnly || breakpoint.current !== "lg") return
    const next = toItems(layout)
    const k = key(next)
    if (k === saved.current) return
    clearTimeout(timer.current)
    timer.current = setTimeout(() => {
      saved.current = k
      void saveDashboardLayout(next)
    }, 400)
  }

  return (
    <div ref={containerRef} className="dashboard-grid">
      {mounted && (
        <Responsive
          width={width}
          layouts={layouts}
          breakpoints={BREAKPOINTS}
          cols={COLS}
          rowHeight={ROW_HEIGHT}
          margin={[16, 16]}
          containerPadding={[0, 0]}
          compactor={verticalCompactor}
          dragConfig={{ enabled: !readOnly, handle: ".card-drag", cancel: "a,button,input" }}
          resizeConfig={{ enabled: !readOnly, handles: ["se"] }}
          onBreakpointChange={(bp) => {
            breakpoint.current = bp
          }}
          onLayoutChange={onLayoutChange}
          onDrag={() => repaint()}
          onResize={() => repaint()}
        >
          {children}
        </Responsive>
      )}
    </div>
  )
}
