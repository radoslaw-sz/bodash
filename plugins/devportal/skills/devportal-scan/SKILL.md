---
name: devportal-scan
description: Scan (discover) the current repository for DevPortal — apps, deploy targets, CI, cloud, issue trackers, monitoring — and submit the result so the Portal can suggest connectors, including ones it does not have yet. Use when the user asks to scan / connect / onboard this repo to DevPortal ("scan this repo for DevPortal", "connect this repo to DevPortal").
---

# DevPortal discovery scan

The DevPortal Portal owns the instructions and the result format; this skill only starts the flow.

1. Call the MCP tool `get_prompt` with `{ "name": "scan-repo" }` (server `devportal`).
   - If the tool is unavailable or the Portal is not reachable, tell the user to start the Portal (`pnpm dev` in the devportal repo) and check `DEVPORTAL_URL`; stop.
2. Follow the returned prompt exactly. It is read-only: do not modify files in the repository.
   After each step — before starting the next one, never batched at the end — call `report_scan_progress` with what you found; the user watches the scan live in the Portal.
3. Submit with `submit_scan_result`. If the Portal returns `errors`, fix them and resubmit (never include secrets).
4. Report briefly to the user using the tool's response: available connectors (credentials go into the Portal form, never the chat), proposed new connectors, and the Portal link from the response (Repositories › Add repository shows what this repo needs).
