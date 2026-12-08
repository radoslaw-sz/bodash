---
"@bodash-app/cli": patch
---

`bodash new` finds older `bodash` MCP servers in other repositories (local scope in Claude Code's configuration: another URL, an older CLI, a token written into the entry), which win over the new one there, and removes them after a yes. The MCP server says where a rejected token came from: one written into its Claude Code entry is to be removed, not replaced with a new token.
