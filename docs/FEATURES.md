# Feature status (checked against the repo)

Source for README, site and docs. `stable` = in the code and tested, `beta` = works, contract may move, `planned` = not built (Roadmap only).

| Feature | Status | Where |
|---|---|---|
| Repo discovery (`scan-repo`, live progress, `submit_scan_result`, proposals → `build-connector`) | stable | `core/prompts`, `/api/scan*`, plugin skill `bodash-scan`, `bodash scan` |
| GitHub: commits, pull-requests (+checks), workflow-runs; native dimension `workflow` | stable | `packages/connectors/github` |
| Vercel: projects, deployments; native dimension `target` | stable | `packages/connectors/vercel` |
| GitLab (gitlab.com or self-managed): commits, merge-requests (+pipeline status), pipelines, deployments | beta (not run against a live GitLab) | `packages/connectors/gitlab` |
| Sentry: errors (grouped issues), projects; native dimension `environment` | beta (not run against a live Sentry) | `packages/connectors/sentry` |
| AWS: CodePipeline runs, ECS deployments, CloudWatch alarms (own SigV4; one account + region per connection) | beta (not run against a live AWS account; CloudWatch's Query protocol is not in AWS's docs as read) | `packages/connectors/aws` |
| GCP, Azure, Snyk, Dependabot, Jira | planned | none |
| Entity kinds: commit, pull-request, pipeline-run, deployment, project; `error` (Sentry) and `monitor` (AWS alarms) have a built-in connector; `issue` has none yet | stable (schemas) | `core/entities.ts` |
| Entity kinds a customer's connector declares (`manifest.entities`, `<namespace>.<name>`); data checked against its kind (strict on build over recorded API responses, per field while serving) | beta | `core/fields.ts`, `core/entity-check.ts`, `core/server/connector-data.ts` |
| ViewSpec, range, transform, derived shape, `checkWidget` | stable | `core/view.ts`, `transform.ts` |
| Blocks: table, list, grouped-list, timeline, stat, stat-row, chart, note, commit-heatmap, ref-graph, sandbox | stable | `packages/ui-blocks` |
| Sandbox blocks (iframe, CSP, versioned, `portal.query` for own inputs) | stable | `packages/sandbox` |
| Promotion sandbox → catalog (`build-block`, `migratePromoted`) | stable | `core/view.ts` |
| Cards + pinned dashboard | stable | `/`, `/api/dashboard` |
| SWR cache, ETag, per-widget budget, "updated X ago" | stable | `core` `createSwrCache`, `lib/http.ts` |
| MCP (stdio, local process) with tools: `create_view`, `update_view`, `delete_view`, `list_views`, `get_view`, `get_resource_data`, `list_catalog`, `list_repositories`, `get_discovery`, `list_scans`, `get_dashboard`, `update_dashboard`, `get_prompt`, `request_credentials`, `report_scan_progress`, `submit_scan_result`, sandbox block tools | stable | `apps/mcp` |
| CLI `bodash`: `new`, `open`, `login`, `dev`, `deploy`, `upgrade`, `backup`, `restore`, `mcp`, `scan`, `store import`, `migrate`, `token`, `user`, `secrets rotate` | stable | `apps/cli` |
| Docker image + Postgres, encrypted credentials, API tokens with scopes, multi-replica | stable | `Dockerfile`, `store-postgres`, docs/DEPLOY.md |
| SSRF guard for connectors | stable | `core/server/safe-fetch.ts` |
| `@bodash-app/sdk` 1.2 (own semver, extensions, namespaces, `renamedFrom`; 1.1 adds the `error` and `monitor` kinds; 1.2 adds `./build`) | beta | `packages/sdk`, on npm from the next release |
| BoDash project (`bodash new` / `dev` / `deploy` / `blocks pull`): your own connectors loaded by the official image at start-up, sandbox blocks in git | beta | `apps/cli/src/project.ts`, `apps/portal/lib/extensions-runtime.ts`, `examples/project-acme` |
| Claude Code plugin + marketplace | stable | `plugins/bodash` |
| Optional anonymous usage ping (off by default) | stable | docs/TELEMETRY.md |
| Users and roles: accounts (Postgres), viewer / editor / admin / owner, invitation links, tokens of people limited by role, view authors, audit log (recorded, no screen) | beta | docs/USERS.md, `store-postgres/src/users.ts`, `apps/portal/lib/auth.ts` |
| Sign in with GitHub: a GitHub App created from Settings, members of your organisation, roles from teams, access ends when they leave | beta (tested against a stand-in for GitHub, not yet against a live organisation) | docs/DEPLOY.md, `apps/portal/lib/github*.ts`, `core/server/github-app.ts` |
| OIDC (SSO), audit screen | planned | docs/USERS.md |
| Proactive mode / Slack, state history | planned | none |
| Delivery state (matrix, env diff, CVE × env, recommendation, `get_state`) | planned | none |
| Chat with data in the Portal | planned (conversation happens in the agent) | none |
| Remote HTTP MCP endpoint (`/mcp`) | planned | MCP is stdio |
| View revisions, rollback, scratch views, private views and personal dashboards, per-view sharing, SSE live update | planned | none |
| Root `LICENSE` | Apache 2.0 | repo root |

## Name and API mapping from the earlier plan

- Product "Devportal/Portal CLI `devportal`" → BoDash, `npx @bodash-app/cli`.
- Planned `PUT /api/views/:slug`, `/api/views/preview`, `GET /api/events`, `/mcp` → today `POST/PUT /api/views[/:id]`, `GET /api/data/:connector/:resource` (preview = `get_resource_data`), no SSE, stdio MCP.
- Token scopes planned (`views:read`, `data:preview`, `blocks:write`) → today `read`, `views:write`, `data:read`, `scan:write`, `admin`.
- `defineBlock` has `shapes` (not `accepts`) and `manifest` + `Component`.
- `@bodash-app/sdk` = the public contract for connectors and blocks (`defineConnector`, `perValue`, `defineBlock`), not an API client.
