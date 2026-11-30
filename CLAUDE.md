@AGENTS.md

# BoDash

AI-configurable developer dashboard. **The Portal never calls AI** — it is a gateway (MCP) that Claude Code talks to. Full vision: [docs/VISION.md](docs/VISION.md).

## Layout (pnpm + turbo monorepo)

| Path | Layer | Notes |
|---|---|---|
| `packages/core` | core | Zod schemas (entities, `ViewSpec`, `ScanResult` v2 + `checkScan`, `Repository`, `RepoScope`), scope binding (`bindParams`, `scopeTargets`), discovery aggregation, connector/block contracts, `Registry`, catalog, prompts, fetch-based Portal client (`client.ts`). `@bodash/core/server` = JSON file store in `.bodash/` (`views.json`, `dashboard.json` card layout, `scans/<repo>.json` per repo, `state.json` dismissed suggestions). No React. |
| `packages/connectors/*` | connectors (plugins) | `defineConnector({ manifest, bind, fetch })`. Manifest: credentials fields, `detect` hints for the scan prompt, resources (→ entity kind), extra `capabilities`, unbound view templates. `bind.repo` maps a repository onto resource params. Live API once credentials are saved, mock data otherwise. |
| `packages/ui-blocks` | UI blocks | `defineBlock({ manifest, Component })`; server components, props validated by zod. `WidgetFrame` renders a widget. |
| `packages/ui` | shadcn primitives | Add components with `pnpm dlx shadcn@latest add <name>` from `apps/portal`. |
| `apps/portal` | Next.js 16 | Pages + HTTP API (`/api/catalog`, `/api/views`, `/api/dashboard`, `/api/repositories[/:id]`, `/api/data/:connector/:resource`, `/api/prompts/:name?arg=…`, `/api/scan`, `/api/scan/progress`, `/api/scans`, `/api/discovery`, `/api/schemas/scan-result`). Plugins are wired in `lib/plugins.ts`; server logic in `lib/gateway.ts`. |
| `apps/mcp` | MCP server | stdio, thin client over the Portal API. Registered in `.mcp.json`; bundled into the plugin by `pnpm build:plugin`. |
| `apps/cli` | CLI | `pnpm bodash scan <dir>` — headless discovery via `claude -p --json-schema`. |
| `plugins/bodash` | Claude Code plugin | Bundled MCP server + `bodash-scan` skill; marketplace in `.claude-plugin/marketplace.json`. |

## Model
- **Integration** (catalog entry, e.g. GitHub) → **Connection** (its credentials in `config.json`, one per provider) → **capabilities** (`<entity>:read` per resource + declared extras such as `pipeline-run:write`, extras only while connected).
- **Repository** = a resource found by discovery (derived from its scan), not the owner of views. Environments are out of scope for now.
- **Template** = ViewSpec shipped by a connector, without scope. **View** = ViewSpec; each widget reads from `source.repos` (`"*"` or repo ids), falling back to `view.scope.repos`, then `"*"`. The Portal fetches per repository via `connector.bind.repo` and merges (newest first); views can mix repositories. Widgets omit repo/project params; explicit params win. Widgets with unmet `requires` are hidden.
- **Card** = a view's short version (`view.card.widgets` + `size`; fallback: the template's card, then the view's stat-cards, then its first widget — `viewCard` in the gateway). **Dashboard** (`/`) = cards of chosen views on a 12-column react-grid-layout grid (drag by the handle, resize from the corner), stored in `dashboard.json` (lg layout only). Adding a template pins its card; AI pins via `update_dashboard`. Until `dashboard.json` exists every view gets a card.
- UI terms: Dashboard (cards) · Views (full) · Setup · Repositories · Integrations · Connections. "Connector" stays internal.

## Conventions
- New connector: package in `packages/connectors/<id>`, map provider data onto core entities (fill `refs` with cross-system ids), implement `bind.repo` (scan identifiers → params; never repo ids in credentials), register in `apps/portal/lib/plugins.ts`, add to `transpilePackages` in `next.config.ts`.
- New block: file in `packages/ui-blocks/src/blocks`, add to `builtinBlocks`. Description is written for the AI.
- "Smart" behaviour = a prompt in `packages/core/src/prompts`, never a model call in the Portal.
- Dismissed suggestions (integrations, templates) live in `state.json` and stay out of the UI and `suggest-views` until restored.
- Onboarding: the first-run screen shows until the first scan lands (or the user skips it — `state.json` `onboardingSkipped`), then lands on the Dashboard (`/?welcome=1`); the setup summary (repositories, connections, views + empty states) lives at `/setup`. Later repositories are added from Repositories › Add repository (`/repositories/add`): live progress, then per-repo integrations (connected / to connect / proposed) and fitting views.
- Discovery: while scanning, agents report live progress (`report_scan_progress` → `.bodash/progress/<repo>.json`, shown on first-run and `/repositories/add`); `submit_scan_result` marks the run done. Agents submit `ScanResult` (one per `repo.id`); integrations without a connector carry a `proposals[]` spec → `build-connector` prompt scaffolds the package. The Portal validates deterministically (schema + secret detection), never infers.
- Secrets only via Portal forms (`.bodash/config.json`, gitignored) — never through MCP.

## Commands
`pnpm dev` (portal on :3000) · `pnpm typecheck` · `pnpm build` · `pnpm build:plugin` · `pnpm bodash scan <dir>`
