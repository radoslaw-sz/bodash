@AGENTS.md

# DevPortal

AI-configurable developer dashboard. **The Portal never calls AI** — it is a gateway (MCP) that Claude Code talks to. Full vision: [docs/VISION.md](docs/VISION.md).

## Layout (pnpm + turbo monorepo)

| Path | Layer | Notes |
|---|---|---|
| `packages/core` | core | Zod schemas (entities, `ViewSpec`, `ScanResult` v2 + `checkScan`), discovery aggregation, connector/block contracts, `Registry`, catalog, prompts, fetch-based Portal client (`client.ts`). `@devportal/core/server` = JSON file store in `.devportal/` (`scans/<repo>.json` per repo). No React. |
| `packages/connectors/*` | connectors (plugins) | `defineConnector({ manifest, fetch })`. Manifest: credentials fields, `detect` hints for the scan prompt, resources (→ entity kind), view templates. Mock data only for now. |
| `packages/ui-blocks` | UI blocks | `defineBlock({ manifest, Component })`; server components, props validated by zod. `WidgetFrame` renders a widget. |
| `packages/ui` | shadcn primitives | Add components with `pnpm dlx shadcn@latest add <name>` from `apps/portal`. |
| `apps/portal` | Next.js 16 | Pages + HTTP API (`/api/catalog`, `/api/views`, `/api/data/:connector/:resource`, `/api/prompts/:name?arg=…`, `/api/scan`, `/api/scan/progress`, `/api/scans`, `/api/discovery`, `/api/schemas/scan-result`). Plugins are wired in `lib/plugins.ts`; server logic in `lib/gateway.ts`. |
| `apps/mcp` | MCP server | stdio, thin client over the Portal API. Registered in `.mcp.json`; bundled into the plugin by `pnpm build:plugin`. |
| `apps/cli` | CLI | `pnpm devportal scan <dir>` — headless discovery via `claude -p --json-schema`. |
| `plugins/devportal` | Claude Code plugin | Bundled MCP server + `devportal-scan` skill; marketplace in `.claude-plugin/marketplace.json`. |

## Conventions
- New connector: package in `packages/connectors/<id>`, map provider data onto core entities (fill `refs` with cross-system ids), register in `apps/portal/lib/plugins.ts`, add to `transpilePackages` in `next.config.ts`.
- New block: file in `packages/ui-blocks/src/blocks`, add to `builtinBlocks`. Description is written for the AI.
- "Smart" behaviour = a prompt in `packages/core/src/prompts`, never a model call in the Portal.
- Discovery: while scanning, agents report live progress (`report_scan_progress` → `.devportal/progress/<repo>.json`, shown on first-run/onboarding); `submit_scan_result` marks the run done. Agents submit `ScanResult` (one per `repo.id`); integrations without a connector carry a `proposals[]` spec → `build-connector` prompt scaffolds the package. The Portal validates deterministically (schema + secret detection), never infers.
- Secrets only via Portal forms (`.devportal/config.json`, gitignored) — never through MCP.

## Commands
`pnpm dev` (portal on :3000) · `pnpm typecheck` · `pnpm build` · `pnpm build:plugin` · `pnpm devportal scan <dir>`
