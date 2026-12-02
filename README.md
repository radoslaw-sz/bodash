# BoDash

Developer dashboard configured by AI. The Portal itself contains no AI: Claude Code (or any MCP client) talks to it through the `bodash` MCP server, scans your repo using prompts the Portal serves, and composes views from building blocks.

See [docs/VISION.md](docs/VISION.md) and [CLAUDE.md](CLAUDE.md).

The application (Portal, MCP, CLI, libraries) lives in `apps/` and `packages/`. The public site is a separate package in `website/`.

```bash
pnpm install
pnpm dev            # app http://localhost:3000  ·  site http://localhost:3001
pnpm dev:app        # Portal only
pnpm dev:website    # site only
```

## Discovery: scan any repo

The Portal serves the `scan-repo` prompt + `ScanResult` JSON schema; the agent scans locally and submits JSON. Connectors the Portal does not have yet come back as **proposals** (spec: credentials, resources → entities, docs) that can be scaffolded with the `build-connector` prompt. Three ways to run it:

1. **Claude Code plugin** (works in every repo — MCP server + `bodash-scan` skill):
   ```
   pnpm build:plugin                              # bundles the MCP server into plugins/bodash/dist
   /plugin marketplace add /path/to/bodash     # inside Claude Code
   /plugin install bodash@bodash
   ```
   Then in any repo: "Scan this repo for BoDash" or `/mcp__bodash__scan-repo`.
2. **MCP only** (Claude Code in this repo via `.mcp.json`, or Cursor with the same server config): `get_prompt('scan-repo')` → `submit_scan_result`.
3. **Headless CLI** (CI, scripts) — runs `claude -p --json-schema` with read-only tools and submits the result:
   ```bash
   pnpm bodash scan /path/to/repo [--dry-run] [--model sonnet]
   pnpm bodash discovery          # connected / available / proposed per repo
   pnpm bodash prompt scan-repo   # raw prompt, for agents without MCP
   ```

Results: http://localhost:3000/repositories/add (live progress, then integrations and views for the scanned repo). Proposed connector → in this repo run `/mcp__bodash__build-connector <id>`.

## Repositories and views

Each scan adds a **repository**. Widgets choose which repositories they read from — one, several or all (`source.repos`, default from the view's `scope.repos`) — and the Portal merges their data, so a view can span repositories ("open PRs across all repos"). Suggested views are **templates**; when adding one you pick its repositories. One connection per integration (GitHub token, Vercel token) serves every repository.

In Claude Code try:

- "Show production deployments from Vercel next to CI runs from GitHub" → `create_view`

The dashboard starts empty: add suggested views per repository from **Add repository** or **Views**, or let Claude Code create them.

## Deploying

The official way to run the Portal is the container image with Postgres: `cp .env.example .env`, fill in the secrets, `docker compose up -d` (port on loopback, sign in with the admin password, create an API token under **Tokens**). Auth is always on in the image; credentials are stored **encrypted** in the database (`BODASH_ENCRYPTION_KEY`) or come from `BODASH_CONNECTIONS`. Several replicas, backup, upgrade, key rotation: [docs/DEPLOY.md](docs/DEPLOY.md). Storage details: [docs/STORE.md](docs/STORE.md). Move local data with `BODASH_DATABASE_URL=… pnpm bodash store import`.
