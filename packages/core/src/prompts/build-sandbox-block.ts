import type { Catalog } from "../catalog"
import { SANDBOX_ALLOWED_IMPORTS, SANDBOX_LIMITS } from "../sandbox-limits"
import type { PromptDefinition } from "./index"

/**
 * build-sandbox-block: Claude Code writes a block's code, the Portal compiles
 * and stores it (save_sandbox_block) and renders it in an isolated frame.
 * Step 3 of the block choice: catalog → chart → sandbox → promotion (build-block).
 */

const KB = 1024

/** Saved sandbox blocks in brief (shared with create-view). */
export function sandboxBlockList(catalog: Catalog, max = 15): string {
  // Promoted blocks are in the catalog now: the agent uses the catalog block.
  const listed = (catalog.sandboxBlocks ?? []).filter((b) => !b.promotedTo)
  if (!listed.length) return "_None saved yet._"
  const shown = [...listed].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, max)
  return [
    ...shown.map((b) =>
      [
        `- \`${b.id}\` v${b.version} — ${b.description.length > 200 ? `${b.description.slice(0, 197)}…` : b.description}`,
        `  inputs: ${Object.entries(b.inputs).map(([n, i]) => `${n} (${i.shapes.join("/")})`).join(", ") || "none"}; props: \`${JSON.stringify((b.propsSchema as { properties?: object }).properties ?? {})}\``,
      ].join("\n"),
    ),
    ...(listed.length > max ? [`- … ${listed.length - max} more: \`list_sandbox_blocks\``] : []),
  ].join("\n")
}

const EXAMPLE = `import { Fragment, useMemo } from "react"
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@bodash/ui/components/tooltip"
import type { BlockProps } from "@bodash/sandbox"

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]

export default function CommitHeatmap({ props, inputs }: BlockProps<{ timeField?: string }>) {
  const field = props.timeField ?? "timestamp"
  const rows = inputs.main?.rows ?? []
  const grid = useMemo(() => {
    const g = DAYS.map(() => Array(24).fill(0) as number[])
    for (const r of rows) {
      const t = new Date(String(r[field]))
      if (!Number.isNaN(t.getTime())) g[(t.getUTCDay() + 6) % 7]![t.getUTCHours()]!++
    }
    return g
  }, [rows, field])
  const max = Math.max(1, ...grid.flat())
  return (
    <TooltipProvider>
      <div className="grid grid-cols-[2.5rem_repeat(24,minmax(0,1fr))] gap-0.5 text-[10px] text-muted-foreground">
        {grid.map((hours, d) => (
          <Fragment key={d}>
            <span className="flex items-center">{DAYS[d]}</span>
            {hours.map((n, h) => (
              <Tooltip key={h}>
                <TooltipTrigger asChild>
                  <span className="aspect-square rounded-sm" style={{ background: n ? \`color-mix(in oklab, var(--chart-1) \${15 + (85 * n) / max}%, transparent)\` : "var(--muted)" }} />
                </TooltipTrigger>
                <TooltipContent>{DAYS[d]} {h}:00 UTC — {n} commits</TooltipContent>
              </Tooltip>
            ))}
          </Fragment>
        ))}
      </div>
      <p className="mt-2 text-xs text-muted-foreground">{rows.length}{inputs.main?.truncated ? "+" : ""} commits · UTC</p>
    </TooltipProvider>
  )
}`

export const buildSandboxBlock: PromptDefinition = {
  name: "build-sandbox-block",
  description: "Write a custom block (React code) that BoDash compiles and renders in an isolated frame — for views no catalog block can show (heatmaps, graphs, joins across sources). No repository or PR needed.",
  args: [
    { name: "id", description: "Block id, kebab-case, e.g. 'commit-heatmap' (an existing id adds a version)" },
    { name: "purpose", description: "What it should show, e.g. 'commits per weekday × hour'" },
  ],
  render: ({ catalog, portalUrl, args }) => {
    const id = args.id ?? "<id>"
    return `# Task: write the sandbox block \`${id}\`

Purpose: ${args.purpose ?? "(ask the user what it should show)"}

## 1. Check first
Order of choice: (1) a catalog block with a \`source.transform\`, (2) \`chart\`, (3) an existing sandbox block (below; reuse or save a new version), (4) a new sandbox block — this task. Sandbox blocks are for what the closed transform + catalog cannot express: custom layouts (heatmaps, matrices), graphs, joins of several sources. Data shaping still belongs in each input's \`range\` / \`transform\` (run server side, before the block).

Saved sandbox blocks:
${sandboxBlockList(catalog)}

## 2. The component
A TSX module with \`export default function Block({ props, inputs, theme })\`:
- \`props\`: what the widget passes (\`props.props\` of the widget), shaped by your props JSON Schema.
- \`inputs[name]\` = \`{ rows, shape, truncated?, warnings? }\` per declared input. \`main\` comes from the widget's \`source\`, every other input from \`sources[name]\`. Shapes: **list** (entities; fields per entity in \`list_catalog\` → fields; \`refs\` holds cross-system ids: JIRA keys, commit SHAs), **series** (\`{ bucket, <metric>: number }\`), **grouped** (\`{ key, items }\`). \`truncated\` = the source had more data (counts are lower bounds) — say so in the UI.
- \`theme\`: "light" | "dark" — styles follow it on their own when you use the tokens below.
- Render only from these props. Keep it pure and fast; heavy work in \`useMemo\`.

Imports — only these (anything else fails to compile):
${SANDBOX_ALLOWED_IMPORTS.map((m) => `\`${m}\``).join(", ")}
- \`@bodash/sandbox\`: \`usePortal()\`, \`timeAgo(iso)\`, \`duration(sec)\`, \`formatNumber(n)\`, \`formatDate(iso)\`, \`tones\` (neutral/success/danger/warning/info → CSS colours), \`chartColor(i)\`, types \`BlockProps<P>\`, \`Input\`, \`Range\`.
- \`@bodash/ui/components/*\`: BoDash's shadcn components (Card…, Badge, Table…, Tooltip + TooltipProvider, Tabs, Progress, ScrollArea, Separator, Skeleton, Avatar, chart: ChartContainer / ChartTooltip / ChartLegend with \`ChartConfig\`); \`@bodash/ui/lib/utils\` → \`cn\`.
- \`recharts\` 3 for anything chart-like (\`isAnimationActive={false}\`).

Styling: Tailwind classes (compiled when you save, arbitrary values like \`grid-cols-[2.5rem_repeat(24,minmax(0,1fr))]\` work) with the theme tokens: \`bg-card\`, \`bg-muted\`, \`text-muted-foreground\`, \`border-border\`, \`text-success\` / \`text-destructive\` / \`text-warning\` / \`text-info\`, \`bg-chart-1\`…\`5\`; in inline styles \`var(--chart-1)\`, \`var(--success)\`, \`var(--muted)\`. The frame is transparent inside the widget's card; its height follows the content.

Not available in the frame (blocked by its CSP / sandbox, the block is removed): network of any kind (fetch, XHR, WebSocket, images except \`data:\` URLs, fonts, workers), cookies and storage, \`eval\` / \`new Function\`, \`window.parent\`, navigating or opening windows, forms. Never put secrets or URLs with tokens in code or props.

Asking for other data: \`const portal = usePortal(); await portal.query("main", { range: { last: "7d" } })\` re-reads one of **this widget's inputs** with another range (≤ ${SANDBOX_LIMITS.queryRangeDays} days; e.g. a range picker inside the block) and resolves to an \`Input\`. Other inputs, resources or wider ranges are refused.

Limits: code ${SANDBOX_LIMITS.codeBytes / KB} KB, compiled ${SANDBOX_LIMITS.jsBytes / KB} KB, CSS ${SANDBOX_LIMITS.cssBytes / KB} KB; data ${SANDBOX_LIMITS.dataBytes / KB / KB} MB per frame; first render within ${SANDBOX_LIMITS.firstRenderMs / 1000} s; a loop running over ${SANDBOX_LIMITS.loopGuardMs / 1000} s in one task stops the block, and a frame that stops responding for ${SANDBOX_LIMITS.heartbeatTimeoutMs / 1000} s is removed — the widget then shows the reason. ${SANDBOX_LIMITS.versionsPerBlock} versions per block (delete unused ones with \`delete_sandbox_block\` { id, version }), ${SANDBOX_LIMITS.blocks} blocks.

## 3. Try the data, then save
1. \`get_resource_data\` with each input's source (range / transform) to see real rows and fields.
2. \`save_sandbox_block\` with:
   - \`id\` "${id}", \`title\`, \`description\` (for an AI choosing blocks: what it shows, which inputs and shapes it needs),
   - \`code\` (the TSX module),
   - \`props\`: JSON Schema \`{ "type": "object", "properties": { … } }\` of its props,
   - \`inputs\`: \`{ "main": { "shapes": ["list"], "description": "commits, last 30 days" }, "<other>": { … } }\`,
   - \`fieldRefs\`: paths into props whose values are field names (\`"timeField"\`, \`"series[].field"\`, \`{ "input": "deploys", "path": "statusField" }\`) — checked against each widget's data,
   - \`examples\`: \`[{ "name", "props", "inputs": { "main": { "rows": [ two or three real-looking rows ] } } }]\`.
   Compile errors come back with \`block.tsx:line:column\`; fix and save again. Each save is a new, immutable version.
3. Use it in a view (\`create_view\` / \`update_view\`): \`{ "id": "heatmap", "block": "sandbox", "layout": { "w": 12 }, "source": { …main… }, "sources": { "<other>": { … } }, "props": { "blockId": "${id}", "version": <saved version>, "props": { … } } }\`. The version is pinned: after saving a new version, update the widgets that should use it. Pin a card with \`update_dashboard\`, then open ${portalUrl}/views/<view id> and check it renders (errors show in the widget).
4. If the block is useful beyond this user, offer to promote it to the catalog: \`get_prompt('build-block', { id: "${id}" })\` (a pull request in the bodash repository).
5. In the user's BoDash project (\`bodash.ext.json\` in the current directory), keep it in git: \`npx bodash blocks pull\` writes \`sandbox-blocks/${id}/block.tsx\` + \`block.json\`; \`npx bodash deploy\` saves a changed one as a new version.

## Example (input main: github/commits, range last 30d)
\`\`\`tsx
${EXAMPLE}
\`\`\`
Saved with \`props\` \`{ "type": "object", "properties": { "timeField": { "type": "string" } } }\`, \`inputs\` \`{ "main": { "shapes": ["list"] } }\`, \`fieldRefs\` \`["timeField"]\`.`
  },
}
