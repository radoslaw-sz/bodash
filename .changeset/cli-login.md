---
"@bodash-app/cli": minor
"@bodash/portal": patch
---

`bodash login [url]` signs a computer's CLI in to a BoDash through the browser: it opens BoDash's new authorize page, and one click sends an API token to the CLI on 127.0.0.1. The token is kept in `~/.config/bodash/config.json` (mode 600), and `bodash mcp`, `scan`, `prompt` and `discovery` read it there. The `claude mcp add` command now holds only the URL, and the plugin works with nothing to export. `--token-stdin` takes a pasted token on a machine without a browser; `bodash logout` forgets a login. `bodash init` signs its own computer in and then, asked first (`--yes` without asking, `--no-mcp` / `--no-scan` to skip), registers BoDash in Claude Code for every repository and scans the repository it was run in, while the browser shows the progress. The first-run screen notices once Claude Code has used its token, and then only asks for the scan.
