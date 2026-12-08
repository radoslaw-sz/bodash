---
name: bodash-scan
description: Scan (discover) the current repository for BoDash — apps, deploy targets, CI, cloud, issue trackers, monitoring — and submit the result so BoDash can suggest connectors, including ones it does not have yet. Use when the user asks to scan / connect / onboard this repo to BoDash ("scan this repo for BoDash", "connect this repo to BoDash").
---

# BoDash discovery scan

BoDash owns the instructions and the result format; this skill only starts the flow.

1. Call the MCP tool `get_prompt` with `{ "name": "scan-repo" }` (server `bodash`).
   - If the tool is unavailable or BoDash is not reachable, tell the user to start BoDash (`docker compose up -d` in their BoDash project, the folder `npx @bodash-app/cli new` made, or `pnpm dev` in the bodash repo) and check `BODASH_URL`; if it answers 401, the user signs the CLI in once with `npx @bodash-app/cli login <BoDash URL>` and reconnects the MCP server (`/mcp`); stop.
2. Follow the returned prompt exactly. It is read-only: do not modify files in the repository.
   After each step — before starting the next one, never batched at the end — call `report_scan_progress` with what you found; the user watches the scan live in BoDash.
3. Submit with `submit_scan_result`. If BoDash returns `errors`, fix them and resubmit (never include secrets).
4. Report briefly to the user using the tool's response: available connectors (credentials go into the BoDash form, never the chat), proposed new connectors, and the BoDash link from the response (Repositories › Add repository shows what this repo needs).
