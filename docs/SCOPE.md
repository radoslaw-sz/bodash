# Scope: what a view reads from

Status: agreed 2026-11-30. All steps are done (1, 1a, 1b, several accounts, first native dimensions).

## Problem

A view's scope is repositories only: `scope.repos` / `source.repos` is `"*"` or a list of repository ids, and `connector.bind.repo` turns a repository into request params. Views also need to be scoped by things that are not repositories:

- **accounts**: two GitHub accounts (work and personal), several Vercel teams. Today `config.json` holds one connection per provider.
- **provider-native things**: Jira and Sentry projects, Vercel targets, AWS accounts, clusters.

## Model

### Dimensions

A scope is a map of **dimensions**. Each dimension maps to `"*"` or a list of value ids:

```ts
scope: {
  repo?: "*" | string[]            // shared dimension
  connection?: "*" | string[]      // "github:default", "github:work", "vercel:acme"
  "jira:project"?: "*" | string[]  // native dimension, declared by a connector
}
```

- **Shared dimensions** (`repo`) link connectors. One repository maps to a GitHub repository, a Vercel project and a Sentry project. The mapping comes from the scan, and each connector translates the value into its own terms.
- **Native dimensions** (`<connector>:<name>`) belong to one connector, for example `jira:project` or `vercel:target`.
- **Environments stay native for now**, for example `vercel:target` or a widget param such as Vercel's `environment`. Providers name them differently. Promote a shared `environment` dimension only when two connectors have a meaningful equivalent.
- A dimension is an `id`, a label and a value source. **Mapping values to request params lives only in the connector** (`bind`).

### Values

- Values are stored by **stable id**, never by display name. Jira keys and Sentry slugs can be renamed.
- **A value carries its connection.**
  - A native value has a single `connection`.
  - A `repo` value has one binding per connector, each with its own connection, because the same repository can live in `github:work` and `vercel:acme`:

    ```ts
    repo: { id, name, bindings: {
      github: { connection: "github:default", owner, repo },
      vercel: { connection: "vercel:default", project },
    } }
    ```

    `Repository.identifiers` is already a per-connector map, so this adds a `connection` to each entry.
- Native values come from the provider API when the user picks them, behind a TTL cache. The scan only **proposes** links, for example repo → Jira project, the same way it proposes views today.

### Semantics

- **Combining:** values within a dimension are a union, and different dimensions intersect. "Repos A and B, connection work" means data from A or B, read through `work` only.
- **Inheritance:** each dimension is resolved on its own. If a widget sets a dimension in `source.scope`, that **replaces** the view's value for that dimension. If it does not set it, the view's value applies, and with no value there either it is `"*"`. This extends today's `effectiveScope` (source ?? view ?? `"*"`) to each dimension.
- **Valid tuples only:** a fetch fans out over the value combinations that actually exist, never the full cartesian product. `connection` is mostly *derived* from the other values (each carries its connection). An explicit `connection` only narrows what is already allowed.
- **Irrelevant dimensions:** a widget whose connector ignores a dimension, such as GitHub commits with `vercel:target`, still renders. It also gets a `dimension-ignored` warning.
- **Stale values:** a stored id that no longer exists is reported as `stale-value`, not silently dropped. Today `scopeTargets` drops unknown repository ids without a word.
- **Dependent dimensions:** value lists take the current selection as input, for example Jira projects of the chosen connection. The cascading UI waits for the first native dimension. The signature allows it from 1a.

## Connections

`config.json` becomes a list of connections with ids, one per provider at first (`github:default`):

```json
{ "version": 2, "connections": [ { "id": "github:default", "connector": "github", "name": "GitHub", "credentials": { … } } ] }
```

- Credentials are entered only through Portal forms, never through MCP. This does not change.
- Saved scopes reference connection ids from the start, so adding a second account later needs no data migration.

## Connector contract

```ts
bind: {
  repo?(values: RepoBinding[]): Query[]           // a set, not one value
  "jira:project"?(values: NativeValue[]): Query[]
}
// Query = { connection: string; params: Record<string, string>; tags: Record<dimension, valueId[]> }  — several ids when the query batches
```

- `bind` takes a **set** of values and decides how many queries to make. JQL `project in (…)` and Sentry `?project=1&project=2` can batch. GitHub REST cannot batch across repositories (only search can, and it has a stricter limit), so it returns one query per repository.
- The shape must not rule out **GitHub GraphQL**: aliases fetch several repositories in one request, and `statusCheckRollup` removes the per-PR check-runs N+1 (`checksFor` in `github/live.ts`, one call per open PR).
- `fetch` returns `{ data, truncated }`. This is done: `FetchResult`, and a bare array still works.

## Fetching

- **Limits and cache per connection, not per widget.** Rate limits count per token: 8 widgets each within their own limit still exhaust it.
  - Use a concurrency limit per connection, plus a cache shared across widgets. Several blocks often read the same commits.
  - The cache key includes the **connection id**, not only the URL and params. Otherwise, with two accounts, `work` data could show up in a `personal` widget.
  - The cache and ETags of a connection are invalidated when its credentials change.
- **Conditional requests (ETag / `If-None-Match`).** GitHub does not count `304` responses against the REST rate limit. Most dashboard refreshes would get a `304`, which makes this the cheapest cache.
- **Query budget.** There is a hard cap on queries per widget fetch. When the cap is hit, the widget shows the partial data and a `query-limit` warning. The N+1 counts toward the budget.
- **N+1 relief before GraphQL:** fetch checks only for the PRs the block displays (its `limit`), not for all 30.
- **Tag results** with the dimension values they came from (`Query.tags`), so the UI can say which repository or target a row is from. Entities already carry `repo` / `project`, and tags make this generic.

## Merging

Merging is a separate task, not part of this design:

- The current blocks are correct: lists are concatenated and sorted by time, and stat cards count, which over concatenation gives a sum.
- Aggregates such as "what is on production now" or a status will need a merge strategy per block or entity kind (concat-sort, sum, group by dimension).

## Warnings

One shape for every kind. This is done in `packages/core/src/connector.ts`:

```ts
interface DataWarning {
  kind: "truncated" | "unbound" | "fetch-failed" | "dimension-ignored" | "stale-value" | "query-limit"
  message: string
  connector?: string
  connection?: string
  dimension?: string
  value?: string
}
```

`connector` / `connection` matter for widgets that mix sources: "truncated" alone doesn't say whether GitHub or Vercel was cut.

## Store migrations

`views.json` and `config.json` get a `version` field.

- **Migrate on read**, the way `migrateView` works today: idempotent, and the new version is written after a successful migration.
- **Back up `config.json` only when the version actually changes** (`config.v1.json`), never on every start. The file holds credentials.

## UI

- **One checklist per dimension**, shown only when the dimension matters for the view's connectors and has two or more values. With one repository and one account, the picker is empty.
- **The add dialog's "Add for other repositories…" becomes "Add with different scope…"**, shown when any relevant dimension has two or more values.
- **Widgets show their warnings** next to their meta (connector name, repositories, sample badge). Today this is a triangle icon with the messages as its tooltip.

## Steps

1. **Done:** `truncated` from connectors (GitHub `Link: rel="next"`, Vercel `pagination.next`), stat cards show "30+", and the `DataWarning` shape.
2. **This document.**
3. **Done — 1a: data model and migrations, no behaviour change.**
   - `config.json` holds a list of connections, plus a version and a backup.
   - `scope` becomes a dimension map, migrated from `scope.repos` / `source.repos`.
   - Repo bindings carry a connection.
   - New `bind` signature.
   - The add-dialog button is renamed.
   Implemented as: `packages/core/src/scope.ts` (`ScopeSchema`, `effectiveScope`, `scopeKey`, `migrateScope`), `connection.ts`, `Repository.bindings`, `BindValue` / `Query` / `perValue` in `connector.ts`, `scopeTargets` in `binding.ts`, `migrateViewInput` (store and `validateView` — agents with an older prompt still send `source.repos`), store `VIEWS_VERSION` / `CONFIG_VERSION` = 2. Validation accepts the dimensions `repo` and `connection` only. If a `connection` narrowing leaves nothing in scope, the widget fails with a clear error instead of falling back to the default connection.
4. **Done — 1b: fetching.**
   - Limits and a cache per connection, keyed by connection id, with ETags.
   - Query budget and checks only for displayed PRs.
   - Result tags.
   - `dimension-ignored` / `stale-value` / `query-limit` warnings.
   - One checklist per dimension in the UI.
   Implemented as: `apps/portal/lib/http.ts` — connectors get `ctx.http` (shared GET cache keyed by connection + credentials fingerprint, fresh 15 s then ETag revalidation, 6 concurrent requests per connection, 60 network requests per widget → `QueryBudgetError`); `MAX_QUERIES_PER_WIDGET` = 20 in the gateway; `ctx.hint.limit` from the widget's `limit` prop (GitHub fetches checks only for the open PRs shown, default 10); `origin` on every entity; warnings `stale-value`, `dimension-ignored` (`ScopeTarget.ignored`), `query-limit`; `scopeDimensions` + `ScopePicker` / add dialog show one checklist per dimension with 2+ values, and "Add with different scope…" only when one exists.
5. **Done — several accounts per provider:** UI for adding a second connection and picking one per repository binding.
   Implemented as: `saveAccount` / `pickRepoConnection` / `connectionsOverview` / `primaryConnection` / `connectionLabel` in the gateway; `repoConnections` in `state.json` (repo → connector → connection), cleaned when a connection is removed; `repositoryFromScan(scan, connectionFor)` binds every detected integration. A repository bound to a removed connection reads through the primary one (never silently mock). Account-wide queries (nothing repository-bound, e.g. Vercel deployments without a project) fan out to every connection in scope. UI: Connections page lists accounts (edit — secrets are never rendered, blank keeps them; remove with confirmation; "Add another … account"); an account picker per repository on Connections and Repositories when an integration has 2+ accounts; the `connection` dimension appears in scope pickers automatically.
6. **Done — first native dimensions**, together with cascading value lists.

   Implemented as `vercel:target` (fixed values production / preview → `environment`) and `github:workflow` (workflow files loaded from the API per connection for the picked repositories, `dependsOn: ["repo"]` → `workflow`; the same file name in several repositories is one value, and its `scope.repo` keeps queries to repositories that have it). Contract: `manifest.dimensions` (`NativeDimension`, data only), `Connector.dimensionValues` (loaders through `ctx.http`), `bind[name]`. Core: `dimensionApplies` (the source's own dimension and the resource takes the param, explicit params win) and `expandNative` (query × value, valid tuples only: same connection, no conflicting params, value present for the query's repositories; values that exist nowhere are dropped → empty result + `stale-value`, never "unfiltered"). Gateway: `nativeDimensionValues` / `nativeDimensionChoice`, validation of keys and fixed values. UI: native dimensions appear in the scope pickers when choosable; dependent ones reload through `loadDimensionChoice` when their parents change (picks that still exist are kept; "all" stays all).

   Why these two: a dimension needs a clean "*" (= no filter). `github:branch` fails that ("*" would mean the default branch), and `vercel:project` competes with `repo` for the same param. Those need their own semantics before they become dimensions.

