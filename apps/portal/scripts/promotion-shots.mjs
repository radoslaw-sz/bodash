#!/usr/bin/env node
/**
 * Screenshots of a promotion for its pull request: every example of every
 * sandbox version a catalog block's `promotedFrom` covers, sandbox (left) vs
 * catalog block (right), from /catalog/<id>/promotion of a running Portal.
 *
 *   node apps/portal/scripts/promotion-shots.mjs <block-id> [--url http://localhost:3000] [--out <dir>]
 *
 * Chromium: BODASH_CHROMIUM, else the newest ~/.cache/ms-playwright/chromium-*.
 * Writes <out>/<block-id>-v<version>-<n>.png (default out: ./promotion-shots).
 */
/* global process */
/* eslint-disable turbo/no-undeclared-env-vars -- a dev script, not a build input */
import { existsSync, mkdirSync, readdirSync } from "node:fs"
import { homedir } from "node:os"
import path from "node:path"
import { chromium } from "playwright-core"

const args = process.argv.slice(2)
const flag = (name, fallback) => {
  const i = args.indexOf(`--${name}`)
  return i >= 0 ? args[i + 1] : fallback
}
const id = args.find((a, i) => !a.startsWith("--") && !args[i - 1]?.startsWith("--"))
if (!id) {
  console.error("usage: promotion-shots.mjs <block-id> [--url http://localhost:3000] [--out dir]")
  process.exit(2)
}
const url = flag("url", process.env.BODASH_URL ?? "http://localhost:3000").replace(/\/$/, "")
const out = path.resolve(flag("out", "promotion-shots"))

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

const browser = await chromium.launch({ executablePath: chromiumPath(), headless: true })
try {
  const page = await browser.newPage({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 1 })
  const res = await page.goto(`${url}/catalog/${encodeURIComponent(id)}/promotion`, { waitUntil: "networkidle" })
  if (!res?.ok()) throw new Error(`${res?.status()} from ${page.url()} — is "${id}" a promoted catalog block?`)
  const pairs = page.locator("[data-promotion-pair]")
  const n = await pairs.count()
  if (!n) throw new Error("no examples on the page")
  // Sandbox frames render after their bundle loads: wait until each has a height.
  await page.waitForFunction(() => [...document.querySelectorAll("[data-side=sandbox] iframe")].every((f) => f.getBoundingClientRect().height > 20), null, { timeout: 15_000 })
  await page.waitForTimeout(500)
  mkdirSync(out, { recursive: true })
  for (let i = 0; i < n; i++) {
    const pair = pairs.nth(i)
    const file = path.join(out, `${id}-${await pair.getAttribute("data-promotion-pair")}.png`)
    await pair.screenshot({ path: file })
    console.log(file)
  }
} finally {
  await browser.close()
}
