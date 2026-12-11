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
  <a href="#features">Features</a> ·
  <a href="#how-it-compares">Comparison</a> ·
  <a href="docs/DEPLOY.md">Deploy</a> ·
  <a href="LICENSE">Apache 2.0</a>
</p>

<p align="center">
  <img src="docs/assets/screenshots/dashboard.png" alt="BoDash dashboard with pinned cards: open PRs, recent commits, CI health, review queue and Vercel deployments" width="900">
</p>

BoDash is a self-hosted developer dashboard that you configure by talking to Claude Code (or any MCP client). The agent scans your repository, proposes integrations (GitHub, GitLab, Vercel, …) and builds views; BoDash shows them, always fresh, to your whole team.

**How it differs from other developer portals:**

- **No platform project.** Backstage-style portals need a platform team, YAML catalogs and plugins. BoDash needs one container and a conversation: a new view is one sentence to your agent.
- **No AI inside.** BoDash never calls a model. It holds your connections, fetches live data (read-only), validates what the agent sends and renders it.
- **Answers that stay.** What an agent tells you in the terminal is gone on the next prompt. A BoDash view stays on the dashboard and refreshes itself.
- **Your keys, your servers.** Credentials go into a BoDash form, never into chat, and never reach the agent.

Full comparison with Backstage, Port and Grafana: [How it compares](#how-it-compares).

## Quickstart

You need Docker and Node 20.9+. There are two ways to use BoDash:

| | For | Start with |
|---|---|---|
| [**Run it**](#1-run-it) | Using BoDash, with the built-in integrations and your own connectors | `npx @bodash-app/cli new` |
| [**Contribute**](#2-contribute) | Built-in connectors and catalog blocks, through a pull request | `git clone` this repository |

### 1. Run it

Make a folder for BoDash first: it becomes your BoDash project, a folder you can keep in git.

```bash
mkdir bodash && cd bodash
npx @bodash-app/cli new
```

It asks where to put the project (this folder, or `~/bodash`) and a namespace for your own connectors (Enter takes a random one, e.g. `calm-otter`). Then it starts BoDash and Postgres in Docker (`docker-compose.yml` and `.env` with generated secrets, kept out of git), opens it in your browser, already signed in, and asks:

- **Connect Claude Code?** Registers BoDash's MCP server for every repository (the command holds no secret).
- **Scan this repository now?** Only when you ran it inside a repository: Claude Code reads it, read-only, while the browser shows the progress live.

In every other repository, ask Claude Code: “Scan this repo for BoDash”. Then add your provider token (GitHub, GitLab, Vercel, …) in the BoDash form, never in chat.

**Your first view.** In Claude Code, ask:

> Show open pull requests older than 3 days, grouped by author.

> Commits per day on main for the last 30 days, as a bar chart.

The agent builds the view and gives you its link. Pin its cards to the dashboard from the view page, or ask the agent to.

**Your own connectors.** When a scan finds a service BoDash has no connector for (your Jira, an internal API, your status page), BoDash offers `/mcp__bodash__build-connector calm-otter.jira`. Paste it into Claude Code, from any repository: the agent writes the connector in your project, written against [`@bodash-app/sdk`](packages/sdk), and the official image loads it. There is no image to build.

```bash
npx bodash deploy    # in the project: tests, bundle, restart your instance (the agent runs it)
npx bodash dev       # optional: a scratch instance on 127.0.0.1:3100, own empty data, reloads your connectors
```

Sandbox blocks live in `sandbox-blocks/` in git (`bodash blocks pull`). `npx @bodash-app/cli open` opens BoDash again later, from anywhere. Reference project: [examples/project-acme](examples/project-acme). Upgrades, backups, a BoDash on a server, other MCP clients: [docs/DEPLOY.md](docs/DEPLOY.md) · [Connect Claude Code from another computer](#connect-claude-code-from-another-computer).

### 2. Contribute

```bash
git clone https://github.com/radoslaw-sz/bodash && cd bodash
pnpm install
pnpm dev            # app http://localhost:3000, site http://localhost:3001
```

From a checkout, data lives in `.bodash/` with no auth. Connect Claude Code from this directory (`.mcp.json` is included), then scan and ask as in [Run it](#1-run-it). A plain connector id (`/mcp__bodash__build-connector jira`) builds a connector into BoDash itself. Architecture and conventions: [CLAUDE.md](CLAUDE.md); how to send a change: [Contributing](#contributing).

### Connect Claude Code from another computer

`new` does it on the machine it runs on. Elsewhere, or for a BoDash on a server:

```bash
npx @bodash-app/cli login https://bodash.example.com   # opens BoDash; one click on Authorize
```

The token stays in the CLI's config (`~/.config/bodash/config.json`), never in Claude Code's settings; the CLI prints the `claude mcp add -s user …` command to run. Or install the plugin (MCP server + the `bodash-scan` skill):

```
/plugin marketplace add radoslaw-sz/bodash
/plugin install bodash@bodash
```

No browser (SSH): create a token in BoDash › API tokens and pass it to `login <url> --token-stdin`. Cursor and other MCP clients use the same server with `BODASH_URL` and `BODASH_TOKEN`.

## Features

| Area | What you get | Status |
|---|---|---|
| Discovery | The agent scans a repo, reports live progress; BoDash shows which integrations are connected, available or proposed. | stable |
| Integrations | GitHub (commits, PRs with checks, workflow runs), Vercel (projects, deployments). Several accounts per provider. | stable |
| More integrations | GitLab, Sentry, AWS (CodePipeline, ECS, CloudWatch alarms), Supabase. | beta (GitLab, Sentry and AWS are tested against recorded API shapes, not yet against live accounts) |
| Views | A view stores a recipe (source, date range, server-side transform, block), never data, so it is always current. | stable |
| Blocks | `table`, `list`, `timeline`, `stat`, `chart` (bar, line, area, pie, radial), `commit-heatmap`, `ref-graph` and more. | stable |
| Sandbox blocks | When no block fits, the agent writes one; it runs in an isolated iframe (no network, no cookies, strict CSP). Good ones are promoted to the catalog. | stable |
| Dashboard | Short cards of each view, pinned to a drag-and-resize grid. | stable |
| Deployment | Docker image + Postgres, encrypted credentials, API tokens with scopes, several replicas. | stable |
| Users and roles | Accounts with viewer / editor / admin / owner roles, invitation links, who made each view, an audit log. The instance password stays as a way back in. | beta |
| Sign in with GitHub | The GitHub App is created from Settings; members of your organisation sign in, roles can come from teams. | beta (tried with github.com, not with an Enterprise Server) |
| Extensions | Your own connectors under your namespace, against `@bodash-app/sdk`. | beta |

<details>
<summary>What a view looks like</summary>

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

BoDash validates every field, type and output shape on save. Exact schemas: `list_catalog` on your instance. Concepts: [docs/views-acceptance.md](docs/views-acceptance.md).

</details>

## How it works

```mermaid
flowchart LR
  you([You]) -- "“open PRs older than 3 days”" --> agent[Claude Code<br/>or any MCP client]
  agent -- "MCP (stdio)<br/>create_view, update_dashboard…" --> portal
  subgraph host [Your infrastructure]
    portal[BoDash<br/>validates · caches · renders]
    secrets[(Credentials<br/>encrypted)]
    portal --- secrets
  end
  portal -- "read-only" --> apis[GitHub · Vercel · …]
  portal --> browser([Dashboard in the browser<br/>for the whole team])
```

All "smart" behaviour is a prompt the agent fetches from BoDash; BoDash itself never calls a model.

## How it compares

| | **BoDash** | Backstage | Port / Cortex / OpsLevel | Grafana |
|---|---|---|---|---|
| Hosting | Self-hosted (Docker + Postgres) | Self-hosted | SaaS (some self-hosted options) | Self-hosted or Grafana Cloud |
| Who configures it | Your coding agent, in conversation | A platform team: YAML catalog, plugins, React code | Admins in a UI (blueprints, scorecards) | Dashboard authors: queries and panels |
| Setup | `npx @bodash-app/cli new`, one container | Scaffold an app, wire plugins, build and deploy it | Sign up, install integrations | Install, add data sources |
| A new view | One sentence to the agent | Write or install a plugin | Configure a blueprint or widget | Build a panel and query |
| Data | Live provider APIs, read-only | Software catalog + plugins | Synced catalog entities | Data sources (metrics, logs, SQL) |
| When nothing fits | The agent writes a sandboxed block; good ones are promoted to the catalog | Write a plugin | Limited to what the product offers | Panel plugins |
| Agents and MCP | Core idea: the agent is the configuration interface | Via plugins | Varies by product | Varies |
| Licence | Apache 2.0 | Apache 2.0 | Proprietary | AGPL-3.0 (OSS) |

This is a summary of how each tool is typically used; check each product for current details. **Choose something else when** you need a large service catalog with ownership and scorecards for hundreds of services (Backstage, Port, Cortex, OpsLevel) or metrics and log observability (Grafana). BoDash is for a small to mid-sized team that wants live answers about repos, CI and deployments without running a platform project. It does not replace those tools; some teams run both.

## Security

Self-hosted, read-only connectors, credentials encrypted on the server and never sent through MCP, auth always on in production, an SSRF-safe outbound client, and AI-written code sandboxed in an iframe. An anonymous usage ping (counts only) is on by default when you answer yes in `new`; it stays off without a terminal and with `DO_NOT_TRACK=1` ([docs/TELEMETRY.md](docs/TELEMETRY.md)). Full model: [docs/DEPLOY.md](docs/DEPLOY.md#security-model).

## Roadmap

Not built yet, and not promised here as features:

- **Delivery state**: service × environment matrix, diff between environments, CVE × environment, promotion recommendation.
- **More integrations**: more of AWS, GCP, Azure, security scanners (Snyk, Dependabot), Jira; Sentry Crons.
- **Proactive mode** with Slack notifications, state history.
- **OIDC (SSO)**, private views and personal dashboards (users, roles and sign in with GitHub are built; see [docs/USERS.md](docs/USERS.md)).
- **Live updates** in open tabs, view history and rollback, per-view sharing.
- **A remote HTTP MCP endpoint** (today MCP runs as a local stdio process).
- **Chat with your data** inside BoDash (today the conversation happens in your agent).

## Contributing

Connectors and blocks are the easiest contributions; each carries tests. Run `pnpm lint && pnpm typecheck && pnpm test` before a PR. See [CONTRIBUTING.md](CONTRIBUTING.md). Security issues: [SECURITY.md](SECURITY.md), not a public issue.

## License

[Apache 2.0](LICENSE).
