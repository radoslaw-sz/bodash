# DevPortal — project vision

## Overview (original brief)

The goal is a dashboard that is fully configurable through AI. The project provides building blocks and an architecture that let a tool like Claude Code talk to the Portal. In Claude Code you can type "draw the links between JIRA tasks and commits", and the Portal should be able to visualize that.

First, the Portal scans an existing repository: what it connects to, where the app or apps are deployed. It then suggests integrations on its own (e.g. AWS, Vercel). Next, it asks for keys and immediately proposes views.

The Portal itself **does not use AI**. It is a **gateway for AI** (MCP-style) that Claude Code, for example, talks to. All "smart" operations (such as scanning a repo) are prompts executed by Claude Code.

## Architecture principles

1. **No AI in the Portal.** The Portal stores configuration, fetches data through connectors and renders views. It never calls a model.
2. **Prompts instead of AI logic.** The Portal serves prompts (e.g. `scan-repo`, `suggest-views`) over MCP. Claude Code runs them locally and sends back the result in a fixed format (JSON validated with a zod schema).
3. **Declarative views.** A view is a `ViewSpec` (JSON): a list of widgets, each pointing to a block (`block`), a data source (`connector` + `resource` + `params`) and props. AI creates and edits views only through this format.
4. **Secrets never pass through AI.** MCP returns a link to a form in the Portal; a human enters the keys.
5. **Layers:**
   - `packages/core` — types, schemas (ViewSpec, ScanResult, entities), connector and block registries, store, prompts. No React/Next.
   - `packages/connectors/*` — plugins (GitHub, Vercel, later JIRA, AWS…). Each has a manifest (credentials, detect, resources) + `fetch` + mocks.
   - `packages/ui-blocks` — UI blocks (deployment list, pipelines, commits, PRs, stats…), each with a manifest describing which entities it accepts.
   - `packages/ui` — shadcn/ui primitives.
   - `apps/portal` — Next.js: UI + HTTP API (gateway).
   - `apps/mcp` — MCP server (stdio), a thin client over the Portal API.

## Onboarding flow

1. Discovery: the agent fetches `scan-repo` (prompt + `ScanResult` JSON Schema), scans the repo locally (read-only) and sends back JSON. Channels: the Claude Code plugin (`devportal-scan` skill + MCP, works in any repo), plain MCP (Claude Code / Cursor), and the headless CLI `devportal scan <dir>` (`claude -p --json-schema`). Scans are per repo (`repo.id`); the Portal merges them into "discovery".
2. The Portal validates the result deterministically (schema, secret detection) and shows integrations as `connected` / `available` (a connector exists) / `proposed` (no connector yet; the agent attached a spec: credentials, resources → entities, docs). A proposal becomes code via the `build-connector` prompt, run inside the devportal repo.
3. The user enters keys in a Portal form.
4. Claude Code: `get_prompt("suggest-views")` + `list_catalog()` → `create_view(...)`.

## Future

- Entities carry `refs` (e.g. JIRA keys in commit messages), the basis for "connection" views (JIRA ↔ commits ↔ deployments).
- Real connector APIs (mocks for now).
