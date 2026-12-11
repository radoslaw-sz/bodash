# @bodash-app/cli

## 0.5.0

### Minor Changes

- Users, roles and sign in with GitHub. BoDash is no longer one shared admin password.

  - Accounts with roles (viewer, editor, admin, owner), invitation and password reset links (no mail server needed), an account page, authors on views and an audit log. Needs Postgres. API tokens belong to a person, never exceed their role and expire after 90 days without use.
  - Sign in with GitHub: BoDash creates the GitHub App from **Single sign-on**; only invited people or every member of your organisation; team roles; access ends when someone leaves (at sign-in, or within six hours). Works with github.com and, untested against a live server, GitHub Enterprise Server. See docs/USERS.md and docs/DEPLOY.md.
  - CLI: `bodash user list|invite|set-role|reset-link` and `bodash sign-in disable|enable github`, run on the database. A rejected token now says why.
  - New sign-in pages and an account menu in the sidebar.

  Upgrading: the instance password keeps working, as owner, and tokens you already have keep working. Everyone signs in again once.

### Patch Changes

- `build-connector` with the id of an existing connector (and what is missing) extends it, instead of building a second connector for the same service.

## 0.4.0

### Minor Changes

- 12bce6d: Your own connectors can declare their own entity kinds, for data no built-in kind describes (email delivery, LLM usage and cost, …).

  - `manifest.entities`: `{ kind: "<namespace>.<name>", title, description, fields, timeField }`, plain data. Resources of the same extension use it as their `entity`; transforms, widget checks, formatters, the catalog and the prompts treat it like a built-in kind. `get_prompt('create-view', { kinds })` gives an agent its fields.
  - Data is checked against its kind: strictly when a connector is built (`bodash deploy` replays each resource's recorded API responses, `connectors/<name>/recordings/<resource>.json`, through its live fetch, and checks its mocks), and per field while serving (a value of the wrong type is dropped, a record without an id or a valid time is dropped and counted, an unknown enum value is kept and reported). Widgets say when some data does not match; `get_resource_data` returns `invalid` and `invalid-data` warnings. `bodash dev` also checks a live sample strictly.
  - SDK: `describeConnectorData` (`@bodash-app/sdk/testing`), types `CustomEntity`, `AnyEntity`, `EntityKindDeclaration`, `FieldMeta`, `FieldType`; `BlockRenderProps.fields`. `bodash deploy` prints warnings for recordings that look like they hold real emails or tokens.
  - `build-connector` no longer stops when no built-in kind fits: it declares one.
  - Fix: data merged from several repositories is ordered newest first by its kind's time field (errors and monitors were not ordered).

## 0.3.1

### Patch Changes

- 1ed3333: A connector built from a scan's proposal shows up where the scan found it: once `bodash deploy` loads `acme.hetzner`, the repository whose scan proposed `hetzner` reads through it and BoDash lists it as available, with no new scan (also for renamed connectors). A scan may name a namespaced connector, and sees what other repositories proposed, so the same service keeps one id and its identifier keys; `build-connector` names the identifier keys in `detect` for the next scans. `build-connector` has the agent deploy to the user's own instance and check it there; `bodash dev` is described as what it is: an optional scratch instance with its own empty data.
- b7ca300: `bodash new` no longer keeps a stale `bodash` MCP server silently: when Claude Code has one for another BoDash or another CLI version (e.g. from `init`), it offers to replace it (`--yes` replaces it). It also says which Claude Code configuration it wrote to (`~/.claude.json` or `$CLAUDE_CONFIG_DIR`) and how to add the server to another one.
- f5933ab: `bodash new` finds older `bodash` MCP servers in other repositories (local scope in Claude Code's configuration: another URL, an older CLI, a token written into the entry), which win over the new one there, and removes them after a yes. The MCP server says where a rejected token came from: one written into its Claude Code entry is to be removed, not replaced with a new token.

## 0.3.0

### Minor Changes

- 4a45e18: One way to run BoDash: `npx @bodash-app/cli new`. `init` is gone.

  - `new` makes a BoDash project (this folder when it is empty and outside a git repository, else `~/bodash`; asked), with a namespace for your own connectors (asked, a random two-word default), starts it, signs this computer in, opens BoDash signed in and, asked first, connects Claude Code and scans the repository it was run in.
  - A connector a scan proposes is offered as your own, `build-connector <namespace>.<id>`; the MCP server tells the agent where the project is, from any repository (only when the namespace matches).
  - Project commands (`open`, `upgrade`, `backup`, `restore`, `deploy`, …) work from anywhere: `--dir`, the current directory, else the project `new` made on this computer. `restore` asks first on a terminal. `deploy` / `dev` install the project's dependencies when they are missing.
  - The project no longer has a `.mcp.json`: `new` registers the MCP server for every repository.
  - Fix: the CLI no longer exits silently while waiting for a starting instance (a health check that hung on Docker's port proxy left Node with nothing to wait for).

- 4a45e18: Usage ping: `bodash new` now asks with **yes** as the default answer. It stays off without a terminal (CI, scripts) and with `--yes`, unless `--telemetry`; `--no-telemetry` and `DO_NOT_TRACK=1` turn it off.

## 0.2.1

### Patch Changes

- a413a2f: `bodash new` works with npm 10 (Node 20 and 22) again: the project it writes pins `vitest` to `~4.0.18`. vitest 4.1 made `vite` a required peer, and npm 10 stopped `npm install` on it with "Cannot read properties of null (reading 'edgesOut')".

## 0.2.0

### Minor Changes

- 1e0c894: `bodash login [url]` signs a computer's CLI in to a BoDash through the browser: it opens BoDash's new authorize page, and one click sends an API token to the CLI on 127.0.0.1. The token is kept in `~/.config/bodash/config.json` (mode 600), and `bodash mcp`, `scan`, `prompt` and `discovery` read it there. The `claude mcp add` command now holds only the URL, and the plugin works with nothing to export. `--token-stdin` takes a pasted token on a machine without a browser; `bodash logout` forgets a login. `bodash init` signs its own computer in and then, asked first (`--yes` without asking, `--no-mcp` / `--no-scan` to skip), registers BoDash in Claude Code for every repository and scans the repository it was run in, while the browser shows the progress. The first-run screen notices once Claude Code has used its token, and then only asks for the scan.
- 1e0c894: An easier start. `bodash init` puts the instance in `~/.bodash` (`BODASH_HOME` or `--dir` to change it) instead of the current directory, so its `.env` never ends up in a repository, and writes a `.gitignore` for `.env` and `backups/`. It asks only about telemetry: the port is the first free one from 3000, and the URL follows it unless `--url` says otherwise. It opens BoDash already signed in, through a one-time link valid for 10 minutes; `bodash open` makes a new one. The `claude mcp add` command printed by `init` and by BoDash (Tokens, first run) now has `-s user`, so BoDash's tools work in every repository, not only in the directory where the command was typed.
- a983919: Your own BoDash project: `bodash new <namespace>` makes a repository for your own connectors (written against `@bodash-app/sdk` from npm) and sandbox blocks, next to the instance that runs them. `bodash dev` runs a second instance that reloads the connectors as you edit, `bodash deploy` bundles them and restarts the instance (no image to build: the official image loads the bundle at start-up), `bodash blocks pull` keeps sandbox blocks in git, and `bodash upgrade` checks the new image runs the project's connectors first. `@bodash/sdk` is now `@bodash-app/sdk` (1.2.0, with `./build`).

## 0.1.2

### Patch Changes

- f8a8e37: `bodash scan` says so when no live progress reached BoDash (the agent's progress tool was unavailable or not called), instead of silently showing only the result. The cost line is gone.

## 0.1.1

### Patch Changes

- Onboarding on a deployed BoDash: create the API token right on the first-run screen (the link to Tokens led back to the first-run screen); the MCP and CLI commands get the token filled in. "Use demo scan result" works again (the demo scan proposed an AWS connector, which BoDash now ships).
