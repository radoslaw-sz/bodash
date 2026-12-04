# @bodash-app/cli

## 0.1.2

### Patch Changes

- f8a8e37: `bodash scan` says so when no live progress reached BoDash (the agent's progress tool was unavailable or not called), instead of silently showing only the result. The cost line is gone.

## 0.1.1

### Patch Changes

- Onboarding on a deployed BoDash: create the API token right on the first-run screen (the link to Tokens led back to the first-run screen); the MCP and CLI commands get the token filled in. "Use demo scan result" works again (the demo scan proposed an AWS connector, which BoDash now ships).
