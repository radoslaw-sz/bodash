---
"@bodash-app/sdk": minor
"@bodash-app/cli": minor
"@bodash/portal": minor
---

Your own connectors can declare their own entity kinds, for data no built-in kind describes (email delivery, LLM usage and cost, …).

- `manifest.entities`: `{ kind: "<namespace>.<name>", title, description, fields, timeField }`, plain data. Resources of the same extension use it as their `entity`; transforms, widget checks, formatters, the catalog and the prompts treat it like a built-in kind. `get_prompt('create-view', { kinds })` gives an agent its fields.
- Data is checked against its kind: strictly when a connector is built (`bodash deploy` replays each resource's recorded API responses, `connectors/<name>/recordings/<resource>.json`, through its live fetch, and checks its mocks), and per field while serving (a value of the wrong type is dropped, a record without an id or a valid time is dropped and counted, an unknown enum value is kept and reported). Widgets say when some data does not match; `get_resource_data` returns `invalid` and `invalid-data` warnings. `bodash dev` also checks a live sample strictly.
- SDK: `describeConnectorData` (`@bodash-app/sdk/testing`), types `CustomEntity`, `AnyEntity`, `EntityKindDeclaration`, `FieldMeta`, `FieldType`; `BlockRenderProps.fields`. `bodash deploy` prints warnings for recordings that look like they hold real emails or tokens.
- `build-connector` no longer stops when no built-in kind fits: it declares one.
- Fix: data merged from several repositories is ordered newest first by its kind's time field (errors and monitors were not ordered).
