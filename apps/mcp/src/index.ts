#!/usr/bin/env node
/**
 * BoDash MCP server.
 *
 * The Portal is the source of truth; this server only translates MCP tool
 * calls into Portal HTTP API calls. No AI logic and no state here.
 */
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js"
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js"
import { createPortalClient, DashboardItemSchema, PortalError, RepoScopeSchema, PROMPTS, ScanProgressEventSchema, ScanResultSchema, type PortalResponse } from "@bodash/core"
import { z } from "zod"
import { buildContract, fetchContract } from "./contract"

const portal = createPortalClient(process.env.BODASH_URL)
const PORTAL = portal.baseUrl
// View tool schemas come from the Portal itself (loose: unknown fields pass through to the Portal, which validates).
const contract = buildContract(await fetchContract(PORTAL))

type ToolResult = { content: { type: "text"; text: string }[]; isError?: boolean }

const text = (value: unknown, isError = false): ToolResult => ({
  content: [{ type: "text", text: typeof value === "string" ? value : JSON.stringify(value, null, 2) }],
  ...(isError && { isError }),
})

async function call(fn: () => Promise<PortalResponse>): Promise<ToolResult> {
  try {
    const res = await fn()
    return text(res.body, !res.ok)
  } catch (err) {
    return text((err as Error).message, true)
  }
}

const server = new McpServer(
  { name: "bodash", version: "0.0.1" },
  {
    instructions:
      "BoDash is a developer dashboard configured by you. It never runs AI itself. " +
      "Discovery/onboarding: get_prompt('scan-repo') → follow it, calling report_scan_progress after each step → submit_scan_result → request_credentials → get_prompt('suggest-views'). " +
      "Connectors the Portal does not have yet are 'proposed' (get_discovery); build one with get_prompt('build-connector', { id }) inside the bodash repo. " +
      "Each widget reads from its scope, a map of dimensions: source.scope.repo ('*' or ids from list_repositories; view.scope is the default per dimension) — views can mix repositories; leave repo/project params out, the Portal fills them per repository. " +
      "To build a view from a user request: get_prompt('create-view') or list_catalog, then create_view / update_view. " +
      "Every view has one or more short versions (`cards[]`, each 1–3 compact widgets) shown on the main dashboard at / — put one there with update_dashboard (pin + card), arrange cards with update_dashboard (layout). " +
      `Views are visible at ${PORTAL}/views/<id>.` +
      (contract.warning ? ` Note: ${contract.warning}` : ""),
  },
)

/** View tool results carry the schema warning, so a mismatch is never silent. */
async function viewCall(fn: () => Promise<PortalResponse>): Promise<ToolResult> {
  const result = await call(fn)
  return contract.warning ? { ...result, content: [...result.content, { type: "text", text: `Note: ${contract.warning}` }] } : result
}

// ---- prompts & catalog -----------------------------------------------------

server.registerTool(
  "get_prompt",
  {
    title: "Get a BoDash task prompt",
    description: `Returns instructions for a BoDash task. Available: ${PROMPTS.map(
      (p) => `${p.name} (${p.description}${p.args?.length ? ` Args: ${p.args.map((a) => `${a.name} — ${a.description}`).join("; ")}` : ""})`,
    ).join("; ")}`,
    inputSchema: {
      name: z.enum(PROMPTS.map((p) => p.name) as [string, ...string[]]),
      args: z.record(z.string(), z.string()).optional().describe("Prompt arguments, e.g. { id: 'aws' } for build-connector"),
    },
  },
  async ({ name, args }) => {
    try {
      return text(await portal.prompt(name, args))
    } catch (err) {
      return text((err as Error).message, true)
    }
  },
)

server.registerTool(
  "list_catalog",
  {
    title: "List connectors, blocks and schemas",
    description: "Connectors (status, resources, credential fields), UI blocks (accepted entities, props JSON schema) and the ViewSpec / ScanResult JSON schemas.",
    inputSchema: {},
  },
  async () => call(() => portal.get("/api/catalog")),
)

server.registerTool(
  "get_resource_data",
  {
    title: "Fetch connector data",
    description:
      "Returns the normalized entities a connector resource produces — use it to inspect real data before designing a view. " +
      "Pass `repos` ('*' or repository ids) to fetch per repository and merge, exactly like a widget would. " +
      "Pass `range` / `transform` (same as a widget's source) to try them: the response has the derived `shape` (list | series | grouped), `rows` and `recordCount`.",
    inputSchema: {
      connector: z.string(),
      resource: z.string(),
      params: z.record(z.string(), z.string()).optional(),
      repos: RepoScopeSchema.optional().describe("'*' or repository ids from list_repositories"),
      range: contract.range.optional(),
      transform: contract.transform.optional(),
    },
  },
  async ({ connector, resource, params, repos, range, transform }) =>
    call(() =>
      portal.get(
        `/api/data/${encodeURIComponent(connector)}/${encodeURIComponent(resource)}${portal.query({
          ...params,
          repos: repos === undefined ? undefined : repos === "*" ? "*" : repos.join(","),
          range: range ? JSON.stringify(range) : undefined,
          transform: transform ? JSON.stringify(transform) : undefined,
        })}`,
      ),
    ),
)

// ---- repositories ----------------------------------------------------------

server.registerTool(
  "list_repositories",
  {
    title: "List repositories",
    description:
      "Scanned repositories with detected integrations and per-connector bindings (connection + public identifiers). Use their ids in a widget's source.scope.repo (or a view's scope.repo); '*' means all.",
    inputSchema: {},
  },
  async () => call(() => portal.get("/api/repositories")),
)

// ---- onboarding ------------------------------------------------------------

server.registerTool(
  "report_scan_progress",
  {
    title: "Report scan progress (discovery)",
    description:
      "While running the scan-repo task, report each finished step and what it found so the user sees live progress in the Portal. " +
      "Call it right after each step finishes and BEFORE starting the next one (repo → apps → deploy → integrations → proposals) — never batch the calls at the end. submit_scan_result marks the scan as done. " +
      "Names and paths only — never secret values. Set `error` only if you abort the scan.",
    inputSchema: ScanProgressEventSchema.shape,
  },
  async (event) => call(() => portal.post("/api/scan/progress", event)),
)

server.registerTool(
  "submit_scan_result",
  {
    title: "Submit repository scan result (discovery)",
    description:
      "Store the result of the scan-repo task in the Portal (upsert per repo.id). The Portal validates it and rejects anything that looks like a secret; on errors fix them and resubmit. Returns which connectors are available / proposed and next steps.",
    inputSchema: { result: ScanResultSchema },
  },
  async ({ result }) => call(() => portal.post("/api/scan", result)),
)

server.registerTool(
  "list_scans",
  { title: "List scanned repositories", description: "All stored scan results (one per repo).", inputSchema: {} },
  async () => call(() => portal.get("/api/scans")),
)

server.registerTool(
  "get_discovery",
  {
    title: "Get discovery summary",
    description:
      "All scans merged per connector with status: connected (credentials set), available (connector exists, not connected yet — views show sample data), proposed (no connector yet, spec proposed — build with prompt build-connector), unsupported.",
    inputSchema: {},
  },
  async () => call(() => portal.get("/api/discovery")),
)

server.registerTool(
  "request_credentials",
  {
    title: "Ask the user for connector credentials",
    description: "Returns a Portal URL where the user enters credentials. Secrets must never be passed through the AI — do not ask the user to paste tokens into the chat.",
    inputSchema: { connector: z.string().optional() },
  },
  async ({ connector }) =>
    text(
      `Ask the user to open ${PORTAL}/${connector ? `connectors#${connector}` : "repositories"} and enter credentials (several accounts per integration are possible — "Add another account")` +
        (connector ? ` for "${connector}".` : " for the detected integrations."),
    ),
)

// ---- views -----------------------------------------------------------------

server.registerTool(
  "list_views",
  { title: "List views", description: "All dashboard views (ViewSpec).", inputSchema: {} },
  async () => call(() => portal.get("/api/views")),
)

server.registerTool(
  "get_view",
  { title: "Get a view", description: "A single ViewSpec by id.", inputSchema: { id: z.string() } },
  async ({ id }) => call(() => portal.get(`/api/views/${encodeURIComponent(id)}`)),
)

server.registerTool(
  "create_view",
  {
    title: "Create a view",
    description: "Create a dashboard view. The Portal validates blocks, connectors, resources and props and returns errors to fix.",
    inputSchema: { spec: contract.viewSpec },
  },
  async ({ spec }) => viewCall(() => portal.post("/api/views", spec)),
)

server.registerTool(
  "update_view",
  {
    title: "Replace a view",
    description: "Replace an existing view with a new ViewSpec (send the full spec; fetch it first with get_view).",
    inputSchema: { id: z.string(), spec: contract.viewSpecUpdate },
  },
  async ({ id, spec }) => viewCall(() => portal.put(`/api/views/${encodeURIComponent(id)}`, spec)),
)

server.registerTool(
  "delete_view",
  { title: "Delete a view", description: "Delete a view by id.", inputSchema: { id: z.string() } },
  async ({ id }) => call(() => portal.del(`/api/views/${encodeURIComponent(id)}`)),
)

// ---- main dashboard (cards) --------------------------------------------------

server.registerTool(
  "get_dashboard",
  {
    title: "Get the main dashboard",
    description: "Cards on the main dashboard: one item per pinned card (viewId + cardId — a view can have several cards pinned), positioned on a 12-column grid (x, y, w, h; a row is ~80px).",
    inputSchema: {},
  },
  async () => call(() => portal.get("/api/dashboard")),
)

server.registerTool(
  "update_dashboard",
  {
    title: "Change the main dashboard",
    description:
      "pin: put one of a view's cards on the dashboard (first free slot, sized by the card's size; `card` picks it, default = the view's first card). " +
      "unpin: remove a card (with `card`) or all of the view's cards (without) — the view stays. " +
      "layout: replace all positions — send every card you want to keep (fetch get_dashboard first).",
    inputSchema: {
      pin: z.string().optional().describe("View id whose card to add"),
      unpin: z.string().optional().describe("View id whose card(s) to remove"),
      card: z.string().optional().describe("Card id within the view (view.cards[].id) for pin / unpin"),
      layout: z.array(DashboardItemSchema).optional().describe("Full layout replacing the current one"),
    },
  },
  async ({ pin, unpin, card, layout }) => {
    if (layout) return call(() => portal.put("/api/dashboard", { items: layout }))
    if (pin) return call(() => portal.post("/api/dashboard", { viewId: pin, cardId: card, action: "pin" }))
    if (unpin) return call(() => portal.post("/api/dashboard", { viewId: unpin, cardId: card, action: "unpin" }))
    return text("Pass one of: pin, unpin, layout.", true)
  },
)

// ---- MCP prompts (show up as slash commands in Claude Code) -----------------

for (const p of PROMPTS) {
  const argsSchema = Object.fromEntries(
    (p.args ?? []).map((a) => [a.name, a.required ? z.string().describe(a.description) : z.string().optional().describe(a.description)]),
  )
  server.registerPrompt(p.name, { title: p.name, description: p.description, ...(p.args?.length && { argsSchema }) }, async (args: Record<string, string | undefined>) => {
    let promptText: string
    try {
      promptText = await portal.prompt(p.name, args)
    } catch (err) {
      promptText = `BoDash error: ${err instanceof PortalError ? err.message : String(err)}`
    }
    return { messages: [{ role: "user" as const, content: { type: "text" as const, text: promptText } }] }
  })
}

await server.connect(new StdioServerTransport())
