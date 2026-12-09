# BoDash project `acme`

This folder runs **your BoDash** (docker-compose.yml + .env, from the official image) and holds
**your own extension**: connectors under the namespace `acme`, and sandbox blocks kept in git.
The instance loads the connectors at start-up — there is no image to build.

## Layout
- `bodash.ext.json` — namespace and the SDK range.
- `connectors/<name>.ts` — `export default defineConnector({ manifest: { id: "acme.<name>", … }, fetch })`,
  one file per connector; its other modules and tests go in `connectors/<name>/`.
- `connectors/<name>/recordings/<resource>.json` — raw API responses (anonymised) each resource's live fetch is checked against.
- `sandbox-blocks/<id>/block.tsx` + `block.json` — sandbox blocks (`bodash blocks pull` writes them from the instance).

## Rules
- Import BoDash only from `@bodash-app/sdk` (and `@bodash-app/sdk/testing` in tests) — never `@bodash/*`.
- Reach the network only through `ctx.http` — not `fetch`, `node:http(s)`, `net`, `tls`, `WebSocket`, nor a
  dependency that uses them: `bodash deploy` refuses such a bundle.
- Ids carry the namespace: connectors `acme.<name>`, dimensions `acme.<name>:<dim>`, templates `acme-…`,
  entity kinds a connector declares (`manifest.entities`) `acme.<name>`.
- Records match their entity kind exactly (declared fields only, dates ISO 8601 with a zone): `bodash deploy` replays each
  resource's recording through its live fetch and refuses the bundle when a record does not fit.
- Never put credentials in code or files: the user enters them in BoDash (Connections).
- New connector: `get_prompt('build-connector', { id: 'acme.<name>' })` from the bodash MCP server
  (BoDash offers it for each connector a scan proposes).

## Commands
- `npm test` — the connectors' tests (each has `describeConnectorSources(import.meta.dirname)` and
  `describeConnectorData(connector, import.meta.dirname)`).
- `npx bodash deploy` — install (first time), tests, bundle, restart the instance, report whether the extension is active.
  This is how a connector reaches the user's BoDash, with their scanned repositories: run it after every change.
- `npx bodash dev` — optional: a separate scratch instance on http://127.0.0.1:3100 (its own empty data,
  no repositories) that reloads the connectors as you edit. Never the place to check a connector for the user.
- `npx bodash blocks pull` — save the instance's sandbox blocks into `sandbox-blocks/`.
- `npx bodash upgrade` — move the instance to the BoDash version of the installed `@bodash-app/cli`.
