# DevPortal

Developer dashboard configured by AI. The Portal itself contains no AI: Claude Code (or any MCP client) talks to it through the `devportal` MCP server, scans your repo using prompts the Portal serves, and composes views from building blocks.

See [docs/VISION.md](docs/VISION.md) and [CLAUDE.md](CLAUDE.md).

```bash
pnpm install
pnpm dev            # http://localhost:3000
```

Then open Claude Code in this repo (the `devportal` MCP server is registered in `.mcp.json`) and try:

- „Zeskanuj repo dla DevPortalu” → `scan-repo` prompt → `submit_scan_result`
- „Pokaż deploymenty produkcyjne z Vercela obok runów CI z GitHuba” → `create_view`

On first start the Portal seeds two views from connector templates: **GitHub overview** and **Vercel deployments** (mock data).
