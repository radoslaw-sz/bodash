# Contributing to BoDash

Thanks for helping. Connectors and blocks are the easiest place to start; bug fixes and docs are just as welcome.

For anything larger than a fix (a new concept, a change to the view format, the store or the MCP tools), open an
issue first so we can agree on the shape before you write the code.

Security problems: not as an issue, see [SECURITY.md](SECURITY.md).

## Setup

Node ≥ 20.9 and pnpm (the version is pinned in `package.json`, `corepack enable` picks it up).

```bash
pnpm install
pnpm dev            # Portal http://localhost:3000 (data in .bodash/, no auth), website http://localhost:3001
```

`BODASH_DEMO=1 pnpm dev:app` runs the Portal on sample data. To try it with Claude Code, the repository's `.mcp.json`
registers the MCP server from the checkout.

## Before you open a pull request

```bash
pnpm lint && pnpm typecheck && pnpm test
```

CI runs the same, plus the store tests on a real Postgres, the production build and the Docker image. The sandbox
security tests need a Chromium (`pnpm --filter @bodash/sandbox exec playwright-core install chromium`); they fail
without one, never skip.

If the change is visible to users (the Portal, the CLI, the MCP tools, the image), add a changeset:
`pnpm changeset` and pick `@bodash/portal` / `bodash` (they share one version).

## Where things go

The architecture, the layout of the monorepo and the conventions are in [CLAUDE.md](CLAUDE.md); the idea behind
the project in [docs/VISION.md](docs/VISION.md). The short version:

- **The Portal never calls a model.** "Smart" behaviour is a prompt in `packages/core/src/prompts` that the agent
  runs.
- **A connector** is a package in `packages/connectors/<id>`: map the provider onto core entities, implement
  `bind.repo`, reach the network only through `ctx.http`, never the global `fetch`. Register it in
  `apps/portal/lib/plugins.ts` and `transpilePackages` in `apps/portal/next.config.ts`. It carries
  `describeConnectorSources(import.meta.dirname)` like the existing ones. With Claude Code:
  `get_prompt('build-connector', { id })`.
- **A block** is one file, `packages/ui-blocks/src/blocks/<id>.block.tsx`, then `pnpm --filter @bodash/ui-blocks gen`.
  Its manifest needs `examples` (they drive the snapshot tests: `vitest run -u` to update) and a description written
  for the AI. Block code runs on the server; `pnpm lint` enforces what it may import.
- **Secrets** come only from Portal forms or `BODASH_CONNECTIONS`, never through MCP, never in logs.

## Pull requests

- One topic per pull request, with tests for what it changes.
- Describe what changed and why; screenshots for UI changes.
- Commits with a clear subject; we squash or rebase on merge.

By contributing you agree that your contribution is licensed under the [Apache License 2.0](LICENSE), the project's
licence.
