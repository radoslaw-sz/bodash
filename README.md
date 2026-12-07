<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/logo-dark.svg">
    <img src="docs/assets/logo.svg" alt="BoDash" width="260">
  </picture>
</p>

<p align="center">
  <strong>Ask your coding agent for a dashboard. See it in your browser in seconds.</strong>
</p>

<p align="center">
  <a href="#quickstart">Quickstart</a> ·
  <a href="#how-it-works">How it works</a> ·
  <a href="#how-it-compares">Comparison</a> ·
  <a href="docs/DEPLOY.md">Deploy</a> ·
  <a href="LICENSE">Apache 2.0</a>
</p>

<p align="center">
  <img src="docs/assets/screenshots/dashboard.png" alt="BoDash dashboard with pinned cards: open PRs, recent commits, CI health, review queue and Vercel deployments" width="900">
</p>

BoDash is a self-hosted developer dashboard that you configure by talking to Claude Code (or any MCP client). The agent scans your repository, proposes integrations, and builds views from a fixed set of blocks. The Portal shows them, always fresh, to your whole team.

The Portal itself never calls an AI model. It is a gateway: it holds your connections, fetches data, validates what the agent sends and renders it.

## Why BoDash

- **Answers vanish in the terminal.** An agent can tell you which PRs are stuck or what is deployed. You can't share that answer, and it is gone on the next prompt. A BoDash view stays on the dashboard and refreshes itself.
- **Portals are heavy.** Backstage-style tools need a platform team, YAML catalogs and plugins. BoDash needs a Docker container and a conversation.
- **Your keys, your servers.** Self-hosted, read-only integrations, and credentials that never reach the agent.

## How it works

```mermaid
flowchart LR
  you([You]) -- "“open PRs older than 3 days”" --> agent[Claude Code<br/>or any MCP client]
  agent -- "MCP (stdio)<br/>create_view, update_dashboard…" --> portal
  subgraph host [Your infrastructure]
    portal[BoDash Portal<br/>validates · caches · renders]
    secrets[(Credentials<br/>encrypted)]
    portal --- secrets
  end
  portal -- "read-only" --> apis[GitHub · Vercel · …]
  portal --> browser([Dashboard in the browser<br/>for the whole team])
```

1. **The agent discovers.** It reads your repository locally and reports what it found (`scan-repo` prompt); the Portal validates the result and shows which integrations are connected, available or proposed.
2. **You connect.** Tokens go into a Portal form, never into chat.
3. **The agent builds views** from a fixed set of blocks (or writes a sandboxed one when none fits). A view stores a *recipe* (source, range, transform), never data, so it is current every time someone opens it.
4. **The team uses it.** Pin short cards to a drag-and-resize dashboard; no agent needed to look at it.

The Portal never calls a model. All "smart" behaviour is a prompt the agent fetches from the Portal.

## How it compares

| | **BoDash** | Backstage | Port / Cortex / OpsLevel | Grafana |
|---|---|---|---|---|
| Hosting | Self-hosted (Docker + Postgres) | Self-hosted | SaaS (some self-hosted options) | Self-hosted or Grafana Cloud |
| Who configures it | Your coding agent, in conversation | A platform team: YAML catalog, plugins, React code | Admins in a UI (blueprints, scorecards) | Dashboard authors: queries and panels |
| Setup | `npx @bodash-app/cli init`, one container | Scaffold an app, wire plugins, build and deploy it | Sign up, install integrations | Install, add data sources |
| A new view | One sentence to the agent | Write or install a plugin | Configure a blueprint or widget | Build a panel and query |
| Data | Live provider APIs, read-only | Software catalog + plugins | Synced catalog entities | Data sources (metrics, logs, SQL) |
| When nothing fits | The agent writes a sandboxed block; good ones are promoted to the catalog | Write a plugin | Limited to what the product offers | Panel plugins |
| Agents and MCP | Core idea: the agent is the configuration interface | Via plugins | Varies by product | Varies |
| Licence | Apache 2.0 | Apache 2.0 | Proprietary | AGPL-3.0 (OSS) |

This is a summary of how each tool is typically used; check each product for current details. **Choose something else when** you need a large service catalog with ownership and scorecards for hundreds of services (Backstage, Port, Cortex, OpsLevel) or metrics and log observability (Grafana). BoDash is for a small to mid-sized team that wants live answers about repos, CI and deployments without running a platform project. It does not replace those tools; some teams run both.

## Features

| Area | What you get | Status |
|---|---|---|
| Discovery | An agent scans a repo (`scan-repo` prompt), reports live progress and submits a validated result. The Portal shows which integrations are connected, available or proposed. | stable |
| Integrations | GitHub (commits, pull requests with check status, workflow runs) and Vercel (projects, deployments, production/preview targets). Several accounts per provider, per-repository account pick. | stable |
| More integrations | GitLab (gitlab.com or self-managed: commits, merge requests, pipelines, deployments), Sentry (errors, projects), AWS (CodePipeline runs, ECS deployments, CloudWatch alarms) and Supabase (projects, migrations). | beta (GitLab, Sentry and AWS are tested against recorded API shapes, not yet against live accounts) |
| Views | Declarative JSON: source + date range + server-side transform + block. Widgets store a recipe, never data, so they are always current. | stable |
| Transforms | `where`, `groupBy` (with `hour/day/week/month` buckets), `aggregate` (`count/sum/avg/min/max`), `sort`, `limit`. Output shape (list, series, grouped) is derived. | stable |
| Blocks | `table`, `list`, `grouped-list`, `timeline`, `stat`, `stat-row`, `chart` (bar, line, area, pie, radial), `note`, `commit-heatmap`, `ref-graph`. | stable |
| Sandbox blocks | When no block fits, the agent writes one. It runs in an isolated iframe (no network, no cookies, CSP), compiled and versioned on the server. | stable |
| Promotion | A sandbox block that proved itself becomes a catalog block through a pull request (`build-block` prompt). Widgets switch automatically. | stable |
| Dashboard and cards | Every view has short "cards" you pin to a drag-and-resize dashboard. | stable |
| Caching | Stale-while-revalidate per widget and per fetch plan, ETags, rate-limit budget; widgets show "updated X ago". | stable |
| Views from Claude Code | MCP tools `create_view`, `update_view`, `get_resource_data`, `update_dashboard`, `save_sandbox_block` and more. | stable |
| Deployment | Docker image + Postgres, `npx @bodash-app/cli init/upgrade/backup/restore`, encrypted credentials, API tokens with scopes, several replicas. | stable |
| Extensions | Your own connectors and blocks under your namespace, built into your image against `@bodash-app/sdk`. | beta (SDK is not published to npm yet) |

See [Roadmap](#roadmap) for what is not built.

### Screenshots

Taken from the public demo's sample data (`pnpm shots` regenerates them).

<table>
  <tr>
    <td width="50%"><img src="docs/assets/screenshots/view-ci-health.png" alt="CI health view with a runs-per-day chart"><br><sub><b>A view</b>: stat row, a chart built by a server-side transform, and a list.</sub></td>
    <td width="50%"><img src="docs/assets/screenshots/view-review-queue.png" alt="Review queue view with tables"><br><sub><b>Tables with check status</b>, per-repository account pick.</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/assets/screenshots/catalog.png" alt="Catalog of blocks and prompts the agent sees"><br><sub><b>The catalog</b>: what the agent sees through <code>list_catalog</code>.</sub></td>
    <td width="50%"><img src="docs/assets/screenshots/setup.png" alt="Setup summary"><br><sub><b>Setup</b>: repositories, connections and views at a glance.</sub></td>
  </tr>
</table>


## Quickstart

You need Docker and Node 20.9+. There are three ways to use BoDash:

- **Run it**: `npx @bodash-app/cli init`. The official image, configured by your agent; no code of yours.
- **Your own project**: `npx @bodash-app/cli new <namespace>`. A repository of yours with your own connectors (written against `@bodash-app/sdk`) and sandbox blocks in git, next to the instance that runs them. No image to build. See [Your own project](#your-own-project).
- **Contribute**: clone this repository. Built-in connectors and catalog blocks, through a pull request. See [Development](#development).

To run it:

```bash
npx @bodash-app/cli init
```

Run it in your repository. It writes `docker-compose.yml` and a `.env` with generated secrets to `~/.bodash` (never into your repository; `BODASH_HOME` or `--dir` to change it), starts BoDash and Postgres on the first free port from 3000 and signs this computer's CLI in. Then it asks two questions:

- **Connect Claude Code?** It runs `claude mcp add -s user bodash …` for you: every repository gets BoDash's tools, and the command holds no secret (the token is in the CLI's own config file).
- **Scan this repository now?** Claude Code reads it, read-only, while your browser, already signed in, shows the progress live.

`--yes` answers both, `--no-mcp` / `--no-scan` skips them. Later, `npx @bodash-app/cli open` opens BoDash signed in, and in any repository you can ask Claude Code:

> Scan this repo for BoDash. Add your provider token (GitHub, GitLab, Vercel, …) in the Portal form (never in chat), then ask:

> Show open pull requests older than 3 days, grouped by author.

> Commits per day on main for the last 30 days, as a bar chart.

Manage the instance:

```bash
npx @bodash-app/cli open        # open BoDash, signed in
npx @bodash-app/cli login <url> # sign this computer in to a BoDash (another machine, a server)
npx @bodash-app/cli upgrade     # backup, then move to this CLI's version
npx @bodash-app/cli backup      # pg_dump and .env as two separate files
npx @bodash-app/cli restore <file.sql> --yes
```

Details, configuration variables and key rotation: [docs/DEPLOY.md](docs/DEPLOY.md).

## Your own project

When BoDash lacks a connector for a service you use, and it would not belong in BoDash itself (an internal API, your own status page), keep it in a repository of yours:

```bash
npx @bodash-app/cli new acme      # acme-bodash/: the project, and an instance that runs it
cd acme-bodash && claude          # get_prompt('build-connector', { id: 'acme.jira' })
npx bodash dev                    # a second instance on 127.0.0.1:3100 that reloads your connectors
npx bodash deploy                 # tests, bundle, restart the instance
```

- `connectors/<name>.ts` holds one connector each (`acme.<name>`), written against `@bodash-app/sdk` from npm. `bodash deploy` bundles them into one file, and the official image loads it at start-up. There is no image to build, and no BoDash code in your repository.
- `sandbox-blocks/<id>/` keeps your sandbox blocks in git: `bodash blocks pull` saves them from the instance, `bodash deploy` saves a changed one as a new version. Views stay in the instance.
- `bodash upgrade` first checks that the new image runs your connectors (the SDK it provides), then backs up and switches.
- A connector reaches the network only through `ctx.http`. `bodash deploy` refuses a bundle in which a connector or one of its dependencies uses the network directly.
- Catalog blocks (server components) still need a build: write them in a bodash checkout ([docs/DEPLOY.md](docs/DEPLOY.md#extensions)).

The reference project is [examples/project-acme](examples/project-acme).

## Connect Claude Code

`bodash init` does this on the machine it runs on. On another computer, or for a BoDash on a server:

```bash
npx @bodash-app/cli login https://bodash.example.com   # opens BoDash; one click on Authorize
```

The CLI keeps the API token in `~/.config/bodash/config.json` (mode 600), never in Claude Code's settings, and prints the command to run next. Then one of:

1. **Plugin** (works in any repo; MCP server and the `bodash-scan` skill), nothing to set after `bodash login`:
   ```
   /plugin marketplace add radoslaw-sz/bodash
   /plugin install bodash@bodash
   ```
2. **MCP only**: `claude mcp add -s user bodash -e BODASH_URL=<url> -- npx -y @bodash-app/cli mcp` (`-s user`: in every repository, not only the directory you typed it in). Cursor and other MCP clients use the same server, with `BODASH_URL` and `BODASH_TOKEN` in their settings.

No browser on that computer (SSH): create a token in BoDash › API tokens and paste it into `npx @bodash-app/cli login <url> --token-stdin`.

To run discovery from CI or scripts: `npx @bodash-app/cli scan <dir>` (runs `claude -p` read-only and submits the result).

The MCP server is a thin client over the Portal's HTTP API. To work with several instances (local and production), `bodash login` to each (`--no-default` keeps the current default) and register one MCP entry per instance with its own `BODASH_URL`; the token for each comes from the CLI's config.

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
- **Your own, outside this repo**: connectors in [your own project](#your-own-project) (`npx @bodash-app/cli new <namespace>`), loaded by the official image, with no build. Catalog blocks of your own are built into an image from a checkout with `BODASH_EXTENSIONS_DIR` ([docs/DEPLOY.md](docs/DEPLOY.md#extensions)).

Architecture and conventions: [CLAUDE.md](CLAUDE.md), [docs/VISION.md](docs/VISION.md).

## Development

```bash
pnpm install
pnpm dev            # app http://localhost:3000, site http://localhost:3001
pnpm test && pnpm typecheck
```

From a checkout, data lives in `.bodash/` with no auth; `pnpm bodash store import` moves it to Postgres.

## License

[Apache 2.0](LICENSE).

## Roadmap

Not built yet, and not promised here as features:

- **Delivery state**: service × environment matrix, diff between environments with commit classification, CVE × environment, promotion recommendation, `get_state` / `get_env_diff` tools.
- **More integrations**: more of AWS (Lambda, ECR, Inspector), GCP, Azure, security scanners (Snyk, Dependabot), Jira; Sentry Crons.
- **Proactive mode** with Slack notifications, state history, multiple users and roles, SSO.
- **Live updates** (SSE) in open tabs, view revision history and rollback, scratch views, per-view sharing.
- **A remote HTTP MCP endpoint** (today MCP runs as a local stdio process over the HTTP API).
- **Chat with your data** inside the Portal (today the conversation happens in your agent).

## Contributing

Connectors and blocks are the easiest contributions; each carries tests (`describeConnectorSources`, block snapshot tests). Run `pnpm lint && pnpm typecheck && pnpm test` before a PR.
See [CONTRIBUTING.md](CONTRIBUTING.md). Security issues: [SECURITY.md](SECURITY.md), not a public issue.
