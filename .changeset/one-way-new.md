---
"@bodash-app/cli": minor
"@bodash/portal": minor
---

One way to run BoDash: `npx @bodash-app/cli new`. `init` is gone.

- `new` makes a BoDash project (this folder when it is empty and outside a git repository, else `~/bodash`; asked), with a namespace for your own connectors (asked, a random two-word default), starts it, signs this computer in, opens BoDash signed in and, asked first, connects Claude Code and scans the repository it was run in.
- A connector a scan proposes is offered as your own, `build-connector <namespace>.<id>`; the MCP server tells the agent where the project is, from any repository (only when the namespace matches).
- Project commands (`open`, `upgrade`, `backup`, `restore`, `deploy`, …) work from anywhere: `--dir`, the current directory, else the project `new` made on this computer. `restore` asks first on a terminal. `deploy` / `dev` install the project's dependencies when they are missing.
- The project no longer has a `.mcp.json`: `new` registers the MCP server for every repository.
- Fix: the CLI no longer exits silently while waiting for a starting instance (a health check that hung on Docker's port proxy left Node with nothing to wait for).
