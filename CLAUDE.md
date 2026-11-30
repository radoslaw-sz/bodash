@AGENTS.md

# BoDash

AI-configurable developer dashboard. **The Portal never calls AI** — it is a gateway (MCP) that Claude Code talks to. Full vision: [docs/VISION.md](docs/VISION.md).

## Layout (pnpm + turbo monorepo)

| Path | Layer | Notes |
|---|---|---|
| `packages/core` | core | Zod schemas (entities, `ViewSpec`, `ScanResult` v2 + `checkScan`, `Repository`, `RepoScope`), scope binding (`bindParams`, `scopeTargets`), discovery aggregation, connector/block contracts, `Registry`, catalog, prompts, fetch-based Portal client (`client.ts`). `@bodash/core/server` = JSON file store in `.bodash/` (`views.json`, `dashboard.json` card layout, `scans/<repo>.json` per repo, `state.json` dismissed suggestions). No React. |
| `packages/connectors/*` | connectors (plugins) | `defineConnector({ manifest, bind, fetch })`. Manifest: credentials fields, `detect` hints for the scan prompt, resources (→ entity kind), extra `capabilities`, unbound view templates. `bind.repo` turns a set of repositories into queries (`perValue` = one per repository; each query names its connection). Live API once a connection exists, mock data otherwise. |
| `packages/ui-blocks` | UI blocks | `defineBlock({ manifest, Component })`; server components, props validated by zod. `WidgetFrame` renders a widget. |
| `packages/ui` | shadcn primitives | Add components with `pnpm dlx shadcn@latest add <name>` from `apps/portal`. |
| `apps/portal` | Next.js 16 | Pages + HTTP API (`/api/catalog`, `/api/views`, `/api/dashboard`, `/api/repositories[/:id]`, `/api/data/:connector/:resource`, `/api/prompts/:name?arg=…`, `/api/scan`, `/api/scan/progress`, `/api/scans`, `/api/discovery`, `/api/schemas/scan-result`). Plugins are wired in `lib/plugins.ts`; server logic in `lib/gateway.ts`. |
| `apps/mcp` | MCP server | stdio, thin client over the Portal API. Registered in `.mcp.json`; bundled into the plugin by `pnpm build:plugin`. |
| `apps/cli` | CLI | `pnpm bodash scan <dir>` — headless discovery via `claude -p --json-schema`. |
| `plugins/bodash` | Claude Code plugin | Bundled MCP server + `bodash-scan` skill; marketplace in `.claude-plugin/marketplace.json`. |

## Model
- **Integration** (catalog entry, e.g. GitHub) → **Connection** = an account (`<connector>:<name>` with credentials in `config.json` v2; several per provider — Connections page: add / edit (blank secret = keep) / remove; each repository reads through its picked account (`state.json` `repoConnections`) else the primary one (`:default`, else the first) — `listRepositories`, `primaryConnection`) → **capabilities** (`<entity>:read` per resource + declared extras such as `pipeline-run:write`, extras only while connected).
- **Repository** = a resource found by discovery (derived from its scan), not the owner of views. Environments are native per connector (`vercel:target`; native dimensions `<connector>:<name>` = `manifest.dimensions` + `bind[name]` + optional `dimensionValues` loader; generalized scope — dimensions, connections — is designed in [docs/SCOPE.md](docs/SCOPE.md)). Connector `fetch` returns `{ data, truncated }` (or a bare array) and calls APIs through `ctx.http` (per-connection cache + ETag, rate limit, per-widget budget — `lib/http.ts`), never the global fetch; data problems are `DataWarning`s.
- **Template** = ViewSpec shipped by a connector, without scope. **View** = ViewSpec; each widget reads from its scope — a map of dimensions (`repo`, `connection`; `"*"` or ids): `source.scope` replaces `view.scope` per dimension, unset = `"*"` (`effectiveScope`). Repositories carry per-connector `bindings` (connection + scan ids); the Portal fetches the queries `connector.bind.repo` returns and merges (newest first); views can mix repositories. Widgets omit repo/project params; explicit params win. Widgets with unmet `requires` are hidden.
- **Cards** = a view's short versions (`view.cards[]`: `id`, optional `title`, `widgets`, `size`; first = main card; fallback: the template's cards, then one `summary` card from the view's stat-cards or first widget — `viewCards` in the gateway; legacy single `card` is migrated in the store). **Dashboard** (`/`) = pinned cards (`viewId` + `cardId`, each card at most once, several per view allowed) on a 12-column react-grid-layout grid (drag by the handle, resize from the corner), stored in `dashboard.json` (lg layout only). Adding a template: "Add to dashboard" opens `AddViewDialog` (pick repositories + cards, all repositories and the main card preselected; same template + same repository set → the existing view, only cards get pinned); the view page (`#cards`) pins/unpins each card; AI pins via `update_dashboard` (`pin` + `card`). Until `dashboard.json` exists every view gets its main card.
- UI terms: Dashboard (cards) · Views (full) · Setup · Repositories · Integrations · Connections. "Connector" stays internal.

## Conventions
- New connector: package in `packages/connectors/<id>`, map provider data onto core entities (fill `refs` with cross-system ids), implement `bind.repo` (`perValue((v) => params from v.ids)`; never repo ids in credentials), register in `apps/portal/lib/plugins.ts`, add to `transpilePackages` in `next.config.ts`.
- New block: file in `packages/ui-blocks/src/blocks`, add to `builtinBlocks`. Description is written for the AI.
- "Smart" behaviour = a prompt in `packages/core/src/prompts`, never a model call in the Portal.
- Dismissed suggestions (integrations, templates) live in `state.json` and stay out of the UI and `suggest-views` until restored.
- Onboarding: the first-run screen shows until the first scan lands (or the user skips it — `state.json` `onboardingSkipped`), then lands on the Dashboard (`/?welcome=1`); the setup summary (repositories, connections, views + empty states) lives at `/setup`. Later repositories are added from Repositories › Add repository (`/repositories/add`): live progress, then per-repo integrations (connected / to connect / proposed) and fitting views.
- Discovery: while scanning, agents report live progress (`report_scan_progress` → `.bodash/progress/<repo>.json`, shown on first-run and `/repositories/add`); `submit_scan_result` marks the run done. Agents submit `ScanResult` (one per `repo.id`); integrations without a connector carry a `proposals[]` spec → `build-connector` prompt scaffolds the package. The Portal validates deterministically (schema + secret detection), never infers.
- Secrets only via Portal forms (`.bodash/config.json`, gitignored) — never through MCP.

## Commands
`pnpm dev` (portal on :3000) · `pnpm typecheck` · `pnpm build` · `pnpm build:plugin` · `pnpm bodash scan <dir>`
