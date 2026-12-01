# Views acceptance list

Real views that the old model (block + fixed props) could not express. Each one is written as a recipe: a source with a range, a transform, the derived shape, and a block with props. The list is the acceptance test for the flexible-views plan: once a stage is done, its rows must work **from a spec alone, with no new code**.

Status: ✅ works now · 🔶 works, with a limit noted · ⏳ waits for the stage named. After stage 3 every view except the sandbox one (12) works from a spec alone; 9–11 were created through MCP as the acceptance check.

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
| 12 | JIRA issues ↔ commits ↔ deployments graph | several | joins across sources | — | sandbox block | ⏳ stage 4 |

Limits:

- **A.** Fixed in stage 2. `where` bounds on the range field narrow the fetch and set its order (`fetchPlan`), so the oldest PRs come first. CI `checks` (one request per PR) are fetched after the transform, only for the rows shown (`Connector.enrich`). Old PRs often have no check runs at all, so the column stays empty for them.
- **B.** Fixed in stage 2: Vercel deployments page through the range (`since`, then `until` = `pagination.next`, up to `MAX_PAGES` × 100). This is tested against a fake API only, because no Vercel account was connected. Projects still read one page of 100.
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

## Backlog

- **GitHub CI checks through GraphQL (`statusCheckRollup`).** `checks` is one REST request per shown PR (N+1). A table of 20 PRs costs 20 requests on a cold cache, and 50 when a transform filters by checks. A single GraphQL query returns the PRs together with `statusCheckRollup`, which makes it the cheapest large saving of API quota. It fits the existing `Connector.enrich` contract (one batched call per connection instead of one per row). docs/SCOPE.md already keeps the query shape open for GraphQL.
- **Filters without a range read only the newest page.** A plain `where` (e.g. `status in [failure]`) without a range filters the newest page only. Widgets say so under the rows and the create-view prompt tells the AI to add a range for complete results. If users still trip over it, consider a default range for filtered lists.
