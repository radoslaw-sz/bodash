#!/usr/bin/env node
/**
 * Screenshots for the README and the public site, from a Portal running with
 * BODASH_DEMO=1 (sample data).
 *
 *   BODASH_DEMO=1 pnpm dev:app
 *   pnpm shots [--url http://localhost:3000] [--out docs/assets/screenshots] [--site website/public/screenshots]
 *
 * Chromium: BODASH_CHROMIUM, else the newest ~/.cache/ms-playwright/chromium-*.
 */
/* eslint-disable turbo/no-undeclared-env-vars -- a dev script, not a build input */
import { copyFileSync, existsSync, mkdirSync, readdirSync } from "node:fs"
import { homedir } from "node:os"
import path from "node:path"
import { chromium } from "playwright-core"

const args = process.argv.slice(2)
const flag = (name, fallback) => {
  const i = args.indexOf(`--${name}`)
  return i >= 0 ? args[i + 1] : fallback
}
const url = flag("url", process.env.BODASH_URL ?? "http://localhost:3000").replace(/\/$/, "")
const out = path.resolve(flag("out", "docs/assets/screenshots"))
const site = path.resolve(flag("site", "website/public/screenshots"))

/** name → page path. Views are the demo's seeded ones. */
const SHOTS = [
  ["dashboard", "/"],
  ["view-ci-health", "/views/github-ci-health"],
  ["view-review-queue", "/views/github-review-queue"],
  ["view-deployments", "/views/vercel-deployments"],
  ["catalog", "/catalog"],
  ["setup", "/setup"],
]

function chromiumPath() {
  if (process.env.BODASH_CHROMIUM) return process.env.BODASH_CHROMIUM
  const cache = path.join(homedir(), ".cache", "ms-playwright")
  const dirs = existsSync(cache) ? readdirSync(cache).filter((d) => /^chromium-\d+$/.test(d)) : []
  const found = dirs
    .sort((a, b) => Number(b.split("-")[1]) - Number(a.split("-")[1]))
    .map((d) => path.join(cache, d, "chrome-linux64", "chrome"))
    .find(existsSync)
  if (!found) throw new Error("no Chromium: set BODASH_CHROMIUM or run `npx playwright install chromium`")
  return found
}

mkdirSync(out, { recursive: true })
mkdirSync(site, { recursive: true })
const browser = await chromium.launch({ executablePath: chromiumPath(), headless: true })
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1.5 })
  for (const [name, route] of SHOTS) {
    const res = await page.goto(url + route, { waitUntil: "networkidle" })
    if (!res?.ok()) throw new Error(`${res?.status()} for ${route} — is the Portal running with BODASH_DEMO=1?`)
    await page.addStyleTag({ content: "nextjs-portal { display: none !important }" }) // dev-mode badge
    await page.waitForTimeout(800) // charts animate in
    const file = path.join(out, `${name}.png`)
    await page.screenshot({ path: file })
    copyFileSync(file, path.join(site, `${name}.png`))
    console.log(file)
  }
} finally {
  await browser.close()
}
