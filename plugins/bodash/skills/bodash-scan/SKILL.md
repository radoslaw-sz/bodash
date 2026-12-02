---
name: bodash-scan
description: Scan (discover) the current repository for BoDash — apps, deploy targets, CI, cloud, issue trackers, monitoring — and submit the result so the Portal can suggest connectors, including ones it does not have yet. Use when the user asks to scan / connect / onboard this repo to BoDash ("scan this repo for BoDash", "connect this repo to BoDash").
---

# BoDash discovery scan

The BoDash Portal owns the instructions and the result format; this skill only starts the flow.

1. Call the MCP tool `get_prompt` with `{ "name": "scan-repo" }` (server `bodash`).
   - If the tool is unavailable or the Portal is not reachable, tell the user to start the Portal (`docker compose up -d` in the folder `bodash init` created, or `pnpm dev` in the bodash repo) and check `BODASH_URL`; if it answers 401, `BODASH_TOKEN` must be an API token from the Portal › Tokens; stop.
2. Follow the returned prompt exactly. It is read-only: do not modify files in the repository.
   After each step — before starting the next one, never batched at the end — call `report_scan_progress` with what you found; the user watches the scan live in the Portal.
3. Submit with `submit_scan_result`. If the Portal returns `errors`, fix them and resubmit (never include secrets).
4. Report briefly to the user using the tool's response: available connectors (credentials go into the Portal form, never the chat), proposed new connectors, and the Portal link from the response (Repositories › Add repository shows what this repo needs).
