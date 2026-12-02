# BoDash

**Ask your coding agent for a dashboard. See it in your browser in seconds.**

BoDash is a self-hosted developer dashboard that you configure by talking to Claude Code (or any MCP client). The agent scans your repository, proposes integrations, and builds views from a fixed set of blocks. The Portal shows them, always fresh, to your whole team.

The Portal itself never calls an AI model. It is a gateway: it holds your connections, fetches data, validates what the agent sends and renders it.

## Why BoDash

- **Answers vanish in the terminal.** An agent can tell you which PRs are stuck or what is deployed. You can't share that answer, and it is gone on the next prompt. A BoDash view stays on the dashboard and refreshes itself.
- **Portals are heavy.** Backstage-style tools need a platform team, YAML catalogs and plugins. BoDash needs a Docker container and a conversation.
- **Your keys, your servers.** Self-hosted, read-only integrations, and credentials that never reach the agent.

## Features

| Area | What you get | Status |
|---|---|---|
| Discovery | An agent scans a repo (`scan-repo` prompt), reports live progress and submits a validated result. The Portal shows which integrations are connected, available or proposed. | stable |
| Integrations | GitHub (commits, pull requests with check status, workflow runs) and Vercel (projects, deployments, production/preview targets). Several accounts per provider, per-repository account pick. | stable |
| Views | Declarative JSON: source + date range + server-side transform + block. Widgets store a recipe, never data, so they are always current. | stable |
| Transforms | `where`, `groupBy` (with `hour/day/week/month` buckets), `aggregate` (`count/sum/avg/min/max`), `sort`, `limit`. Output shape (list, series, grouped) is derived. | stable |
| Blocks | `table`, `list`, `grouped-list`, `timeline`, `stat`, `stat-row`, `chart` (bar, line, area, pie, radial), `note`, `commit-heatmap`, `ref-graph`. | stable |
| Sandbox blocks | When no block fits, the agent writes one. It runs in an isolated iframe (no network, no cookies, CSP), compiled and versioned on the server. | stable |
| Promotion | A sandbox block that proved itself becomes a catalog block through a pull request (`build-block` prompt). Widgets switch automatically. | stable |
| Dashboard and cards | Every view has short "cards" you pin to a drag-and-resize dashboard. | stable |
| Caching | Stale-while-revalidate per widget and per fetch plan, ETags, rate-limit budget; widgets show "updated X ago". | stable |
| Views from Claude Code | MCP tools `create_view`, `update_view`, `get_resource_data`, `update_dashboard`, `save_sandbox_block` and more. | stable |
| Deployment | Docker image + Postgres, `npx bodash init/upgrade/backup/restore`, encrypted credentials, API tokens with scopes, several replicas. | stable |
| Extensions | Your own connectors and blocks under your namespace, built into your image against `@bodash/sdk`. | beta (SDK is not published to npm yet) |
| Paid features | `ee/` is reserved for them, unlocked by an offline-checked licence key. No paid feature ships yet. | planned |

See [Roadmap](#roadmap) for what is not built.

## Quickstart

You need Docker and Node 20.9+.

```bash
npx bodash init
```

This writes `docker-compose.yml` and a `.env` with generated secrets, starts BoDash and Postgres, creates a first API token and prints the command to connect Claude Code:

```bash
claude mcp add bodash …    # printed by `bodash init`
```

Open http://localhost:3000, sign in with the admin password from `.env`, then in Claude Code:

> Scan this repo for BoDash.

The agent reports progress live in the browser. Add your GitHub or Vercel token in the Portal form (never in chat), then ask:

> Show open pull requests older than 3 days, grouped by author.

> Commits per day on main for the last 30 days, as a bar chart.

Manage the instance:

```bash
npx bodash upgrade     # backup, then move to this CLI's version
npx bodash backup      # pg_dump and .env as two separate files
npx bodash restore <file.sql> --yes
```

Details, configuration variables and key rotation: [docs/DEPLOY.md](docs/DEPLOY.md).

## Connect Claude Code

Two ways:

1. **Plugin** (works in any repo; MCP server and the `bodash-scan` skill):
   ```
   /plugin marketplace add radoslaw-sz/devportal
   /plugin install bodash@bodash
   ```
   Set `BODASH_URL` and `BODASH_TOKEN` (Portal › Tokens).
2. **MCP only**: `claude mcp add` with `npx -y bodash mcp`, `BODASH_URL` and `BODASH_TOKEN`. Cursor and other MCP clients use the same server.

To run discovery from CI or scripts: `npx bodash scan <dir>` (runs `claude -p` read-only and submits the result).

The MCP server is a thin client over the Portal's HTTP API. To work with several instances (local and production), register one MCP entry per instance with its own URL and token.

## What a view looks like

```jsonc
{
  "id": "commits-per-day",
  "title": "Commits per day",
  "widgets": [{
    "id": "chart",
    "block": "chart",
    "source": {
      "connector": "github",
      "resource": "commits",
      "range": { "last": "30d" },
      "transform": {
        "groupBy": { "field": "timestamp", "bucket": "day" },
        "aggregate": [{ "op": "count", "as": "commits" }]
      }
    },
    "props": { "type": "bar", "series": [{ "field": "commits", "label": "Commits" }] }
  }]
}
```

The Portal validates every field, type and output shape on save. A stored widget that no longer fits shows "Widget needs updating" with the errors instead of an empty screen. Exact schemas: `GET /api/catalog` (or the `list_catalog` tool) on your instance. Concepts and acceptance criteria: [docs/views-acceptance.md](docs/views-acceptance.md).

## Security model

- **Self-hosted.** Nothing leaves your infrastructure, except an optional anonymous usage ping that is off by default ([docs/TELEMETRY.md](docs/TELEMETRY.md)).
- **Read-only.** Connectors only read.
- **Secrets stay on the server.** Credentials are entered in Portal forms or provided through `BODASH_CONNECTIONS`, never through MCP. In Postgres they are AES-256-GCM encrypted. Agents and AI-written code see data, never keys.
- **Auth always on in production.** One admin password for the UI; hashed API tokens (`bdsh_…`) with scopes (`read`, `views:write`, `data:read`, `scan:write`, `admin`), revocable, with last-used time.
- **Outbound guard.** Connectors reach the network only through one SSRF-safe client (no metadata or link-local addresses, checked at connect time and on redirects).
- **Sandboxed AI code.** Sandbox blocks run in an iframe without network, tokens or cookies, with a strict CSP, optionally on a separate origin (`BODASH_SANDBOX_ORIGIN`), and receive only the rows of their own inputs.

Full model: [docs/DEPLOY.md](docs/DEPLOY.md#security-model).

## Extending

- **Connectors** (`defineConnector`): map a provider onto core entities, implement `bind.repo`, fetch through `ctx.http`. Ask the agent: `/mcp__bodash__build-connector <id>`.
- **Blocks** (`defineBlock`): one file in `packages/ui-blocks/src/blocks/<id>.block.tsx`, then `pnpm --filter @bodash/ui-blocks gen`. The registry is generated and the catalog the agent sees updates itself.
- **Your own, outside this repo**: write against `@bodash/sdk` and build into your image with `BODASH_EXTENSIONS_DIR` ([docs/DEPLOY.md](docs/DEPLOY.md#extensions-and-licensing)).

Architecture and conventions: [CLAUDE.md](CLAUDE.md), [docs/VISION.md](docs/VISION.md).

## Development

```bash
pnpm install
pnpm dev            # app http://localhost:3000, site http://localhost:3001
pnpm test && pnpm typecheck
```

From a checkout, data lives in `.bodash/` with no auth; `pnpm bodash store import` moves it to Postgres.

## Open core and licensing

The core is public. `ee/` is reserved for paid features (planned: proactive notifications, state history, multiple users and roles, SSO) and is unlocked by `BODASH_LICENSE_KEY`, verified offline; open-source code never imports `ee/`. See [ee/README.md](ee/README.md).

The open-source core is licensed under [Apache 2.0](LICENSE). `ee/` is outside that licence; its commercial terms are not written yet (`ee/LICENSE` is empty).

## Roadmap

Not built yet, and not promised here as features:

- **Delivery state**: service × environment matrix, diff between environments with commit classification, CVE × environment, promotion recommendation, `get_state` / `get_env_diff` tools.
- **More integrations**: AWS (ECS, Lambda, ECR, Inspector), GCP, Azure, GitLab, security scanners (Snyk, Dependabot), Jira.
- **Proactive mode** with Slack notifications, state history, multiple users and roles, SSO (paid, in `ee/`).
- **Live updates** (SSE) in open tabs, view revision history and rollback, scratch views, per-view sharing.
- **A remote HTTP MCP endpoint** (today MCP runs as a local stdio process over the HTTP API).
- **Chat with your data** inside the Portal (today the conversation happens in your agent).

## Contributing

Connectors and blocks are the easiest contributions; each carries tests (`describeConnectorSources`, block snapshot tests). Run `pnpm lint typecheck test` before a PR.
