---
"@bodash-app/cli": patch
---

`bodash new` no longer keeps a stale `bodash` MCP server silently: when Claude Code has one for another BoDash or another CLI version (e.g. from `init`), it offers to replace it (`--yes` replaces it). It also says which Claude Code configuration it wrote to (`~/.claude.json` or `$CLAUDE_CONFIG_DIR`) and how to add the server to another one.
