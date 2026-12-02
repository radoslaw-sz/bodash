# Views acceptance list

Real views that the old model (block + fixed props) could not express. Each one is written as a recipe: a source with a range, a transform, the derived shape, and a block with props. The list is the acceptance test for the flexible-views plan: once a stage is done, its rows must work **from a spec alone, with no new code**.

Status: ✅ works now · 🔶 works, with a limit noted · ⏳ waits for the stage named. After stage 3 every view except the sandbox one (12) worked from a spec alone; 9–11 were created through MCP as the acceptance check. Stage 4 adds sandbox blocks: 12–14 work from a spec plus a block saved through MCP (`save_sandbox_block`), with no change to the Portal's code; all three were created through a fresh MCP process as the acceptance check. Stage 5 promotes the two sandbox blocks to the catalog (`commit-heatmap`, `ref-graph`): 12–14 now render the catalog blocks **with their specs unchanged** (see "Promotion", below).

## Model in one paragraph

- **Recipe, not data.** A widget stores `source { connector, resource, params, scope, range?, transform? }` plus `block` + `props`. The Portal runs the recipe server side every time the widget opens.
- **Range and paging.** `range` makes connectors page through everything inside the window (capped at `MAX_PAGES`, then `truncated`).
- **Shape follows from the transform.** No `groupBy` → `list`. `groupBy` + `aggregate` → `series` (`{ bucket, <as>: number }`). `groupBy` alone → `grouped`.
- **Validation.** A block declares the `shapes` it renders and the fields its props point at (`fieldRefs`). `validateView` checks those fields against `fieldsOf(entity)` / `outputFields(transform)`.

## Views

| # | View | Source + range | Transform | Shape | Block + props | Status |
|---|---|---|---|---|---|---|
| 1 | Commits per day, last 30 days | github/commits, `last: 30d` | groupBy timestamp/day, count as commits | series | `chart` bar, series commits | ✅ |
| 2 | PRs open longer than 3 days | github/pull-requests `state=open` | where createdAt lt -3d, sort createdAt | list | `table` title(link), author, createdAt, checks | ✅ (see A) |
| 3 | Open PRs by author | github/pull-requests `state=open` | groupBy author, count as prs, sort -prs | series | `table` bucket (Author), prs, or `chart` bar | ✅ |
| 4 | Failed workflow runs, last 7 days | github/workflow-runs, `last: 7d` | where status eq failure | list | `table` name(link), branch, startedAt, durationSec | ✅ |
| 5 | Workflow duration over time | github/workflow-runs, `last: 30d` | where status eq success; groupBy startedAt/day; avg durationSec as avg, max durationSec as max | series | `chart` line, valueFormat duration | ✅ |
| 6 | Deployments per environment | vercel/deployments, `last: 30d` | groupBy environment, count as deployments | series | `chart` bar (x text) | ✅ (see B) |
| 7 | Successful vs failed deployments per day | vercel/deployments, `last: 14d` | groupBy createdAt/day; count where status eq ready as ok; count where status eq error as failed | series | `chart` bar stacked, tones success/danger | ✅ (see B) |
| 8 | KPI: failed deployments this week | vercel/deployments, `last: 7d` | where status eq error | list | `stat` (counts the list); several KPIs over one source: `stat-row` over an aggregate without groupBy | ✅ (see B) |
| 9 | Commits grouped by day (feed) | github/commits, `last: 7d` | groupBy timestamp/day, sort -key | grouped | `grouped-list` (item: message, author, sha) | ✅ |
| 10 | What is live per environment | vercel/deployments, `last: 30d` | where status eq ready; groupBy environment | grouped | `grouped-list`, `itemsPerGroup: 1` (newest per group) | ✅ |
| 11 | PRs waiting for requested review | github/pull-requests `state=open` | where requestedReviewers gt 0 | list | `table` title, author, requestedReviewers, createdAt | ✅ (see C) |
| 12 | JIRA issues ↔ commits ↔ deployments graph | github/commits `last: 14d` (input `main`) + vercel/deployments `last: 14d` (`sources.deploys`) | — (the block joins by JIRA keys and commit SHAs in `refs`) | list + list | `sandbox` → `ref-graph`; since stage 5 the catalog block `ref-graph` (same spec, `origin` kept) | 🔶 (see D) |
| 13 | Commits by weekday × hour (heatmap) | github/commits, `last: 30d` | — | list | `sandbox` → `commit-heatmap`; since stage 5 the catalog block `commit-heatmap` (same spec) | ✅ |
| 14 | The same heatmap with a 7d / 30d / 90d picker inside the block | as 13 | — | list | `sandbox` → `commit-heatmap`, re-reads `main` through `portal.query`; since stage 5 the catalog block, through `useInputQuery` | ✅ (see E) |

Limits:

- **A.** Fixed in stage 2. `where` bounds on the range field narrow the fetch and set its order (`fetchPlan`), so the oldest PRs come first. CI `checks` (one request per PR) are fetched after the transform, only for the rows shown (`Connector.enrich`). Old PRs often have no check runs at all, so the column stays empty for them.
- **B.** Fixed in stage 2: Vercel deployments page through the range (`since`, then `until` = `pagination.next`, up to `MAX_PAGES` × 100). This is tested against a fake API only, because no Vercel account was connected. Projects still read one page of 100.
- **D.** The block works, the data is thin: this repository's commit messages carry no JIRA keys, and Vercel is not connected (sample deployments, whose SHAs do not match real commits). The graph therefore shows only the dashed key → deployment links from the sample data. With a Jira-style workflow and Vercel connected, the commit column and the solid key → commit → deployment edges fill in from the same spec.
- **E.** `portal.query` re-reads only an input the widget declares, with another range of at most 90 days (`authorizeSandboxQuery`, checked on the server). Larger ranges, other inputs and other widgets get 403 / 422. Since stage 5 the same rules serve catalog blocks with `query: true` (`authorizeInputQuery`, POST `/api/blocks/query`).
- **C.** `requestedReviewers` counts pending review requests. GitHub removes a reviewer from the request once they review, so 0 does not mean "reviewed" — nobody may have been asked. "PRs without any review" needs `reviewDecision` from the GraphQL API and is out of scope for now.

## Example specs

### 1. Commits per day

```json
{ "id": "per-day", "block": "chart",
  "source": { "connector": "github", "resource": "commits", "range": { "last": "30d" },
    "transform": { "groupBy": { "field": "timestamp", "bucket": "day" }, "aggregate": [{ "op": "count", "as": "commits" }] } },
  "props": { "type": "bar", "series": [{ "field": "commits", "label": "Commits" }] } }
```

### 2. PRs open longer than 3 days

```json
{ "id": "stale", "block": "table",
  "source": { "connector": "github", "resource": "pull-requests", "params": { "state": "open" },
    "transform": { "where": [{ "field": "createdAt", "op": "lt", "value": "-3d" }], "sort": "createdAt" } },
  "props": { "columns": [
      { "field": "title", "format": "link" }, { "field": "author" },
      { "field": "createdAt", "label": "Opened" }, { "field": "checks" } ],
    "emptyState": "No pull requests open longer than 3 days" } }
```

### 7. Successful vs failed deployments per day

```json
{ "id": "deploys", "block": "chart",
  "source": { "connector": "vercel", "resource": "deployments", "range": { "last": "14d" },
    "transform": { "groupBy": { "field": "createdAt", "bucket": "day" }, "aggregate": [
      { "op": "count", "as": "ok", "where": [{ "field": "status", "op": "eq", "value": "ready" }] },
      { "op": "count", "as": "failed", "where": [{ "field": "status", "op": "eq", "value": "error" }] } ] } },
  "props": { "type": "bar", "stacked": true,
    "series": [{ "field": "ok", "label": "Ready", "tone": "success" }, { "field": "failed", "label": "Failed", "tone": "danger" }] } }
```

## What the list fixed

### `table` props

| Prop | Description |
|---|---|
| `columns[]` | `{ field, label?, format?, href?, tones? }` |
| `sort?` | `-field` sorts descending |
| `pageSize` | default 20 |
| `emptyState?` | text shown when there are no rows |

The table accepts `list` and `series`, so rankings (view 3) need no extra block.

### Formatters (closed set)

| Formatter | Notes |
|---|---|
| `text` | |
| `number` | |
| `date` | |
| `relative` | |
| `duration` | input in seconds |
| `link` | link target from `href`, default `url` |
| `badge` | `tones`: value → neutral / success / danger / warning / info |
| `avatar` | GitHub picture, initials otherwise |
| `code` | |

The default formatter follows the field type: date → relative, duration → duration, user → avatar, enum → badge, url → link.

### Transform operations

- **Filters (`where`):** eq, ne, in, nin, lt, lte, gt, gte, contains.
- **Buckets:** hour, day, week (ISO, Monday), month. All buckets are in UTC.
- **Aggregates:** count, sum, avg, min, max. Each aggregate can take its own `where` (views 5 and 7), which keeps one series per status without a pivot operation.

### Tones instead of colour names

Chart series and badges take semantic tones that map onto theme variables (`--success`, `--destructive`, …). Untoned series use `--chart-1..5`.

### Block catalog (stage 3)

| Block | Shapes | For |
|---|---|---|
| `list` | list | feeds: commits, runs, deployments (title, status pill, subtitle, right-hand column) |
| `table` | list, series | columns to compare, rankings |
| `timeline` | list | a history on a time axis with status dots |
| `grouped-list` | grouped | items under headings (per day, per environment; `itemsPerGroup: 1` = newest per group) |
| `stat` | list, series | one KPI: a row count or a field reduced over the rows |
| `stat-row` | series | several KPIs from one row of totals (aggregate without groupBy) |
| `chart` | series | bar, line, area over time; pie, radial for shares of a few categories |
| `note` | — | static text |

Every block lives in `packages/ui-blocks/src/blocks/<id>.block.tsx` with examples. These drive its snapshot test, its catalog preview and the example in the AI prompt. A block that the catalog cannot express is added with the `build-block` prompt.

## Sandbox blocks (stage 4)

For what no catalog block can show. Claude Code writes the block's React code (`get_prompt('build-sandbox-block')`) and saves it with `save_sandbox_block`. The Portal compiles it at save time (esbuild; imports only from a fixed list; a time guard goes into every loop; the Tailwind classes the code uses are compiled against the theme tokens) and stores an immutable version. The block renders in `<iframe sandbox="allow-scripts">` (opaque origin) and gets its rows through a MessagePort, never credentials.

```json
{ "id": "graph", "block": "sandbox",
  "source":  { "connector": "github", "resource": "commits", "range": { "last": "14d" } },
  "sources": { "deploys": { "connector": "vercel", "resource": "deployments", "range": { "last": "14d" } } },
  "props": { "blockId": "ref-graph", "version": 2, "props": { "maxCommits": 20 } } }
```

- **Inputs.** A block declares inputs with the shapes each accepts. `source` feeds `main`, and `sources[name]` feeds every other input. Each input is a normal source (range, transform, scope) and goes through the same caches.
- **Validation.** On save and on open, `checkWidget` checks the pinned version: it must exist, `props.props` must match the block's props JSON Schema, every declared input needs a source (and there must be no undeclared ones), each input's shape must fit, and its `fieldRefs` (paths into props such as `series[].field`) must point at output fields.
- **Versions.** Versions are append-only and the widget always pins one. A version that a widget uses cannot be deleted. A deleted version's number is never handed out again.
- **Order of choice** (`create-view`): catalog block → `chart` → sandbox block → promotion to the catalog through `build-block` (stage 5, next section).

### Limits

| What | Limit |
|---|---|
| Source code / compiled JS / compiled CSS | 64 KB / 256 KB / 64 KB |
| Data sent to one frame (all inputs) | 2 MB, refused before the frame is created |
| First render | 3 s |
| Loop in one task | 1 s (compiled-in guard) |
| No heartbeat | 2.5 s → the frame is removed |
| `portal.query` range | ≤ 90 days |
| Versions per block / blocks | 50 existing (delete unused ones) / 100 |
| Memory | not measurable from an opaque origin (no `measureUserAgentSpecificMemory`); bounded indirectly by the data, code and time limits |

Every failure shows its reason in the widget ("Sandbox block … stopped: …").

### Security (automated: `packages/sandbox/e2e`, Chromium 151)

Hostile blocks go through the real compiler, frame document and host code. A server on another origin records every request.

| Attempt | Result |
|---|---|
| fetch, XHR, WebSocket, image, beacon, stylesheet, `<script src>` to another host **and** to another file on the Portal, inline `<script>`, worker, nested frame, CSS `url()` | no request; the in-frame calls fail (CSP `default-src 'none'`, runtime allowed by its exact URL, block script by hash) |
| `eval`, `new Function` | EvalError (no `unsafe-eval`) |
| `document.cookie`, `localStorage`, `parent.document`, `parent.document.cookie`, `top.location` (read and write) | SecurityError; the parent's cookie is never visible |
| `parent.postMessage` with a fake query, port or error | ignored: the host listens only on its MessagePort |
| `portal.query` for another input, `last: 365d`, `since: -200d` | refused (403 / 422) |
| navigation: `location.href` / `replace` / `reload`, link click, `<meta refresh>`, `navigation.navigate` | **zero requests** (the Portal sends `frame-src 'none'` on every page); the frame is removed |
| `window.open`, form submit | blocked without a request (no `allow-popups`; `form-action 'none'`) |
| `while (true)` in render or in an effect | stopped by the guard after 1 s; parent's longest frame gap 33 ms |
| busy 800 ms chunks (dodges the guard) | the parent stays responsive (longest gap 33 ms) |
| ReDoS, ~8 s in one regex call (no loop in the block's code) | no heartbeat, so the frame is removed after 2.8 s; the parent never stalled (longest gap 33 ms) |

**What the tests showed and what remains:**

- **Navigation.** An opaque-origin document gets no Navigation API `navigate` events, so a frame cannot cancel its own navigation. What stops it is the parent's `frame-src 'none'`: srcdoc frames are not URLs, and every URL the frame tries to load is refused before a request. As a second layer, the host removes a frame that loads a second document and never sends it the port again. **Residual risk:** without that header (a proxy that strips it, or a page that is not the Portal's), one navigation request leaves with whatever the block encoded in the URL, which is at most its own widget's rows. The test "without the Portal's frame-src" pins this down. On a deployment, keep the header and prefer a separate origin.
- **Long synchronous work.** Chromium runs sandboxed frames in their own process, so even a long regex never froze the parent, and the heartbeat watchdog removed the frame. Browsers without that isolation would freeze the parent until the task ends. For production, set **`BODASH_SANDBOX_ORIGIN`**: frames then load from `<origin>/sandbox/frame/<id>/<version>` (still sandboxed, with the CSP also as a header), which puts them on another site and therefore in another process everywhere. The Portal's `frame-src` then allows only that path.

## Promotion (stage 5)

A sandbox block that proved itself becomes a catalog block (`*.block.tsx`, reviewed in a pull request), and the widgets that used it switch to it **without anyone editing a view**.

**Flow.** `get_prompt('build-block', { id })` for a saved sandbox block renders the promotion: read every used version (`get_sandbox_block`), pick the versions whose props the new zod schema takes as they are, translate the contract, write the block, test, compare, open a PR. The prompt does the translation and the code; the Portal does the rest deterministically.

| Sandbox block | Catalog block |
|---|---|
| props JSON Schema | zod object with the same keys (no `.strict()`) |
| `inputs` | `manifest.inputs` (only when there is more than `main`) |
| `fieldRefs` paths | `fieldRefs(props)`; `{ input, field }` for other inputs |
| examples per input | `examples[]` (`rows` = main, `inputs.<name>` = the others), copied unchanged |
| `usePortal().query` | `query: true` + `useInputQuery` |
| the frame | a server `Component`, plus a `"use client"` `<id>-view.tsx` for state |

**What the Portal does.**
- `promotedFrom: { blockId, versions }` in the manifest is the mapping — it lives in the repository, since the block arrives with code. The catalog test checks that each sandbox version is claimed once, that every example passes `strictAccepts` (parse succeeds, **no key dropped**) and that examples fit the fields.
- `migratePromoted` (`packages/core/src/view.ts`) runs inside `migrateViewInput`, so **every store** (files, memory, Postgres) applies it on read and on save, as does `validateView`. A widget `{ block: "sandbox", props: { blockId, version, props } }` pinned to a promoted version, with props the block accepts as they are, becomes `{ block: <id>, props, source, sources, origin: { blockId, version } }`. Stored specs are not rewritten until the view is saved. Versions the promotion does not cover, and widgets whose props would lose a key, stay sandbox widgets.
- **Revert / rolling deploy.** A widget whose block this build does not know but that has an `origin` goes back to the sandbox block it came from, with the same props. So reverting the PR (or an older instance on a shared Postgres) shows the sandbox widget again. The sandbox versions therefore stay: a version that a widget keeps as `origin` counts as in use and cannot be deleted. Ship the infrastructure first and a promotion later; an instance without stage 5 does not know `origin`.
- `list_sandbox_blocks` / `get_sandbox_block` mark promoted versions (`promotedTo`, derived from the catalog, never stored); `create-view` no longer lists promoted blocks; saving a new version of a promoted block warns.
- **Review.** `/catalog/<id>/promotion` renders every example of every promoted version twice (frame, catalog block, same props and rows); `apps/portal/scripts/promotion-shots.mjs <id>` captures them for the PR. The PR states what the code can do besides rendering and lists its imports.
- **Lint boundary.** The code now runs on the server (env, files, credentials), so `pnpm lint` limits `src/blocks/**` (`packages/ui-blocks/block-rules.js`): an import allowlist, types only from `@bodash/core`, only components from a `"use client"` view, and no `fetch`, `process`, `require`, `eval`, `Function`, `globalThis`, `window`, dynamic `import()`, `import.meta` or `dangerouslySetInnerHTML`. A re-read of data goes through `useInputQuery` only.

**Multi-input blocks.** A catalog block may declare `inputs` (`main` = `source`, the others from `sources[name]`). `checkWidget` then checks the sources the same way as for sandbox blocks (`checkInputs`); the block gets `rows` = main and `inputs`. `ref-graph` is the first one. Blocks without `inputs` still refuse `sources`.

**Interactive blocks.** `query: true` lets a catalog block re-read one of its own inputs with another range (≤ 90 days) from the browser: `useInputQuery({ viewId, widgetId })` → POST `/api/blocks/query` (the Portal re-checks the widget, the input and the range). Outside a saved view (catalog preview, promotion page) the hook is disabled, and `commit-heatmap` shows its picker disabled.

**Done.** `commit-heatmap` (v4) and `ref-graph` (v2) are in the catalog. Views 12–14 render the catalog blocks from unchanged specs (`origin` set, no iframe), the picker re-reads through `/api/blocks/query` (7d / 90d 200, 120d 422, another input 403), deleting a used sandbox version is refused, and running the code without the block on the same data brings the sandbox widgets back with the original props. Known difference: the frame draws with its own chart tokens, the catalog block with the Portal's theme.

**Lesson.** A value imported from a `"use client"` file into a server file is a client reference on the server: a constant used in a zod schema broke `strictAccepts` in the Next build while vitest (no RSC boundaries) passed. The lint rule and the prompt now say it.

## Backlog

- **GitHub CI checks through GraphQL (`statusCheckRollup`).** `checks` is one REST request per shown PR (N+1). A table of 20 PRs costs 20 requests on a cold cache, and 50 when a transform filters by checks. A single GraphQL query returns the PRs together with `statusCheckRollup`, which makes it the cheapest large saving of API quota. It fits the existing `Connector.enrich` contract (one batched call per connection instead of one per row). docs/SCOPE.md already keeps the query shape open for GraphQL.
- **Filters without a range read only the newest page.** A plain `where` (e.g. `status in [failure]`) without a range filters the newest page only. Widgets say so under the rows and the create-view prompt tells the AI to add a range for complete results. If users still trip over it, consider a default range for filtered lists.
