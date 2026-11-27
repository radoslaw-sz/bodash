#!/usr/bin/env node
/**
 * DevPortal MCP server.
 *
 * The Portal is the source of truth; this server only translates MCP tool
 * calls into Portal HTTP API calls. No AI logic and no state here.
 */
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js"
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js"
import { PROMPTS, ScanResultSchema, ViewSpecSchema } from "@devportal/core"
import { z } from "zod"

const PORTAL = (process.env.DEVPORTAL_URL ?? "http://localhost:3000").replace(/\/$/, "")

type ToolResult = { content: { type: "text"; text: string }[]; isError?: boolean }

const text = (value: unknown, isError = false): ToolResult => ({
  content: [{ type: "text", text: typeof value === "string" ? value : JSON.stringify(value, null, 2) }],
  ...(isError && { isError }),
})

async function api(path: string, init?: RequestInit): Promise<ToolResult> {
  let res: Response
  try {
    res = await fetch(`${PORTAL}${path}`, {
      ...init,
      headers: { "content-type": "application/json", ...init?.headers },
    })
  } catch {
    return text(`DevPortal is not reachable at ${PORTAL}. Start it with \`pnpm dev\` in the devportal repo.`, true)
  }
  if (res.status === 204) return text("ok")
  const body = await res.json().catch(() => ({}))
  return text(body, !res.ok)
}

const json = (body: unknown) => ({ body: JSON.stringify(body) })

const server = new McpServer(
  { name: "devportal", version: "0.0.1" },
  {
    instructions:
      "DevPortal is a developer dashboard configured by you. It never runs AI itself. " +
      "Onboarding: get_prompt('scan-repo') → follow it → submit_scan_result → request_credentials → get_prompt('suggest-views'). " +
      "To build a view from a user request: get_prompt('create-view') or list_catalog, then create_view / update_view. " +
      `Views are visible at ${PORTAL}/views/<id>.`,
  },
)

// ---- prompts & catalog -----------------------------------------------------

server.registerTool(
  "get_prompt",
  {
    title: "Get a DevPortal task prompt",
    description: `Returns instructions for a DevPortal task. Available: ${PROMPTS.map((p) => `${p.name} (${p.description})`).join("; ")}`,
    inputSchema: { name: z.enum(PROMPTS.map((p) => p.name) as [string, ...string[]]) },
  },
  async ({ name }) => {
    const res = await api(`/api/prompts/${name}`)
    if (res.isError) return res
    return text(JSON.parse(res.content[0]!.text).text)
  },
)

server.registerTool(
  "list_catalog",
  {
    title: "List connectors, blocks and schemas",
    description: "Connectors (status, resources, credential fields), UI blocks (accepted entities, props JSON schema) and the ViewSpec / ScanResult JSON schemas.",
    inputSchema: {},
  },
  async () => api("/api/catalog"),
)

server.registerTool(
  "get_resource_data",
  {
    title: "Fetch connector data",
    description: "Returns the normalized entities a connector resource produces — use it to inspect real data before designing a view.",
    inputSchema: {
      connector: z.string(),
      resource: z.string(),
      params: z.record(z.string(), z.string()).optional(),
    },
  },
  async ({ connector, resource, params }) =>
    api(`/api/data/${encodeURIComponent(connector)}/${encodeURIComponent(resource)}?${new URLSearchParams(params ?? {})}`),
)

// ---- onboarding ------------------------------------------------------------

server.registerTool(
  "submit_scan_result",
  {
    title: "Submit repository scan result",
    description: "Store the result of the scan-repo task in the Portal. Never include secrets.",
    inputSchema: { result: ScanResultSchema },
  },
  async ({ result }) => api("/api/scan", { method: "POST", ...json(result) }),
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
      `Ask the user to open ${PORTAL}/${connector ? "connectors" : "onboarding"} and enter credentials` +
        (connector ? ` for "${connector}".` : " for the detected integrations."),
    ),
)

// ---- views -----------------------------------------------------------------

server.registerTool(
  "list_views",
  { title: "List views", description: "All dashboard views (ViewSpec).", inputSchema: {} },
  async () => api("/api/views"),
)

server.registerTool(
  "get_view",
  { title: "Get a view", description: "A single ViewSpec by id.", inputSchema: { id: z.string() } },
  async ({ id }) => api(`/api/views/${encodeURIComponent(id)}`),
)

server.registerTool(
  "create_view",
  {
    title: "Create a view",
    description: "Create a dashboard view. The Portal validates blocks, connectors, resources and props and returns errors to fix.",
    inputSchema: { spec: ViewSpecSchema },
  },
  async ({ spec }) => api("/api/views", { method: "POST", ...json(spec) }),
)

server.registerTool(
  "update_view",
  {
    title: "Replace a view",
    description: "Replace an existing view with a new ViewSpec (send the full spec; fetch it first with get_view).",
    inputSchema: { id: z.string(), spec: ViewSpecSchema.omit({ id: true }) },
  },
  async ({ id, spec }) => api(`/api/views/${encodeURIComponent(id)}`, { method: "PUT", ...json(spec) }),
)

server.registerTool(
  "delete_view",
  { title: "Delete a view", description: "Delete a view by id.", inputSchema: { id: z.string() } },
  async ({ id }) => api(`/api/views/${encodeURIComponent(id)}`, { method: "DELETE" }),
)

// ---- MCP prompts (show up as slash commands in Claude Code) -----------------

for (const p of PROMPTS) {
  server.registerPrompt(p.name, { title: p.name, description: p.description }, async () => {
    const res = await api(`/api/prompts/${p.name}`)
    const raw = res.content[0]!.text
    const promptText = res.isError ? `DevPortal error: ${raw}` : (JSON.parse(raw) as { text: string }).text
    return { messages: [{ role: "user", content: { type: "text", text: promptText } }] }
  })
}

await server.connect(new StdioServerTransport())
