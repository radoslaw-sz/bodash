#!/usr/bin/env node
/**
 * BoDash MCP server.
 *
 * The Portal is the source of truth; this server only translates MCP tool
 * calls into Portal HTTP API calls. No AI logic and no state here.
 */
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js"
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js"
import { catalogSummary, createPortalClient, DashboardItemSchema, PortalError, RepoScopeSchema, PROMPTS, ScanProgressEventSchema, ScanResultSchema, type Catalog, type PortalResponse, type TokenSource } from "@bodash/core"
import { z } from "zod"
import { buildContract, fetchContract } from "./contract"
import { projectHint } from "./project-hint"

const tokenSource = process.env.BODASH_TOKEN_SOURCE as TokenSource | undefined
const portal = createPortalClient(process.env.BODASH_URL, { token: process.env.BODASH_TOKEN, tokenSource })
const PORTAL = portal.baseUrl
// A client and a Portal on different API versions fail here with a clear message, not with odd 400s later.
await portal.checkCompatible().catch((err: Error) => {
  if (err instanceof PortalError && err.status === 0 && /client is (older|newer)/.test(err.message)) {
    console.error(`[bodash] ${err.message}`)
    process.exit(1)
  }
})
// View tool schemas come from the Portal itself (loose: unknown fields pass through to the Portal, which validates).
const contract = buildContract(await fetchContract(PORTAL, process.env.BODASH_TOKEN))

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
      `BoDash (${PORTAL}) is a developer dashboard configured by you. It never runs AI itself. ` +
      "Discovery/onboarding: get_prompt('scan-repo') → follow it, calling report_scan_progress after each step → submit_scan_result → request_credentials → get_prompt('suggest-views'). " +
      "Connectors BoDash does not have yet are 'proposed' (get_discovery); build one with get_prompt('build-connector', { id }): '<namespace>.<name>' is the user's own, in their BoDash project (the folder \`npx @bodash-app/cli new\` made; BoDash shows the namespace), a plain id is built into BoDash (a pull request, from a bodash checkout). A connector that exists but lacks what a view needs is extended, never duplicated: get_prompt('build-connector', { id: '<its id>', need: '<what is missing>' }). " +
      "Each widget reads from its scope, a map of dimensions: source.scope.repo ('*' or ids from list_repositories; view.scope is the default per dimension) — views can mix repositories; once repositories are scanned, leave repo/project params out (BoDash fills them per repository); with none scanned, pass them in params. " +
      "To build a view from a user request: get_prompt('create-view') or list_catalog, then create_view / update_view. " +
      "What no catalog block can show (heatmaps, graphs, joins of sources): a sandbox block — get_prompt('build-sandbox-block') → save_sandbox_block → a widget with block 'sandbox'. " +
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
      return text((await portal.prompt(name, args)) + (projectHint(name, args, process.env.BODASH_PROJECT_DIR) ?? ""))
    } catch (err) {
      return text((err as Error).message, true)
    }
  },
)

server.registerTool(
  "list_catalog",
  {
    title: "List connectors, blocks and entity fields",
    description:
      "Overview of what BoDash has: connectors (status, resources, credential fields), UI blocks (id, shapes, accepted entities, description — props come from get_prompt('create-view', { blocks })), saved sandbox blocks and the fields of each entity kind (kinds a connector declares are listed in entityKinds; their fields come from get_prompt('create-view', { kinds })). Without JSON schemas (those are in the create_view / update_view tool schemas).",
    inputSchema: {},
  },
  async () => {
    try {
      const res = await portal.get("/api/catalog")
      const body = res.body as Partial<Catalog> | null
      if (!res.ok || !Array.isArray(body?.blocks) || !Array.isArray(body.sandboxBlocks)) return text(res.body, !res.ok)
      // Compact JSON: the pretty-printed catalog is twice as long for the same content.
      return text(JSON.stringify(catalogSummary(res.body as Catalog)))
    } catch (err) {
      return text((err as Error).message, true)
    }
  },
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
      "While running the scan-repo task, report each finished step and what it found so the user sees live progress in BoDash. " +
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
      "Store the result of the scan-repo task in BoDash (upsert per repo.id). BoDash validates it and rejects anything that looks like a secret; on errors fix them and resubmit. Returns which connectors are available / proposed and next steps.",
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
    description: "Returns a BoDash URL where the user enters credentials. Secrets must never be passed through the AI — do not ask the user to paste tokens into the chat.",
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
    description: "Create a dashboard view. BoDash validates blocks, connectors, resources and props and returns errors to fix.",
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

// ---- sandbox blocks (AI-written blocks, rendered in an isolated frame) -------

server.registerTool(
  "save_sandbox_block",
  {
    title: "Save a sandbox block",
    description:
      "Compile and save a block written as React/TSX code (get_prompt('build-sandbox-block') first: allowed imports, inputs, limits). " +
      "Each save is a new, immutable version of `id`. Compile errors come back with block.tsx:line:column — fix and save again. " +
      "Use it in a widget: { block: 'sandbox', source (input main), sources (other inputs), props: { blockId, version, props } }.",
    inputSchema: { block: contract.sandboxBlock },
  },
  async ({ block }) => viewCall(() => portal.post("/api/sandbox-blocks", { ...(block as object), author: { name: server.server.getClientVersion()?.name } })),
)

server.registerTool(
  "list_sandbox_blocks",
  {
    title: "List sandbox blocks",
    description:
      "Saved sandbox blocks (newest version of each: inputs, props schema, examples) and the widgets that use them. " +
      "`promotedTo` = that version is in the block catalog now (use that block id); `promotions` = catalog blocks promoted from some of its versions.",
    inputSchema: {},
  },
  async () => call(() => portal.get("/api/sandbox-blocks")),
)

server.registerTool(
  "get_sandbox_block",
  {
    title: "Get a sandbox block",
    description:
      "One sandbox block with its source code: the newest version and the list of versions, or one version when `version` is given. " +
      "Versions with `promotedTo` were promoted to that catalog block (widgets switch to it by themselves). Start of a promotion: get_prompt('build-block', { id }).",
    inputSchema: { id: z.string(), version: z.number().int().min(1).optional() },
  },
  async ({ id, version }) => call(() => portal.get(`/api/sandbox-blocks/${encodeURIComponent(id)}${version ? `/${version}` : ""}`)),
)

server.registerTool(
  "delete_sandbox_block",
  {
    title: "Delete a sandbox block or one version",
    description:
      "With `version`: delete that version (refused while a widget uses it — also a catalog widget promoted from it, which keeps it as `origin` for a revert; its number is never reused). " +
      "Without: delete the block with all versions (refused while widgets use it unless `force`).",
    inputSchema: { id: z.string(), version: z.number().int().min(1).optional(), force: z.boolean().optional() },
  },
  async ({ id, version, force }) =>
    call(() => portal.del(`/api/sandbox-blocks/${encodeURIComponent(id)}${version ? `/${version}` : force ? "?force=1" : ""}`)),
)

// ---- MCP prompts (show up as slash commands in Claude Code) -----------------

for (const p of PROMPTS) {
  const argsSchema = Object.fromEntries(
    (p.args ?? []).map((a) => [a.name, a.required ? z.string().describe(a.description) : z.string().optional().describe(a.description)]),
  )
  server.registerPrompt(p.name, { title: p.name, description: p.description, ...(p.args?.length && { argsSchema }) }, async (args: Record<string, string | undefined>) => {
    let promptText: string
    try {
      promptText = (await portal.prompt(p.name, args)) + (projectHint(p.name, args, process.env.BODASH_PROJECT_DIR) ?? "")
    } catch (err) {
      promptText = `BoDash error: ${err instanceof PortalError ? err.message : String(err)}`
    }
    return { messages: [{ role: "user" as const, content: { type: "text" as const, text: promptText } }] }
  })
}

await server.connect(new StdioServerTransport())
