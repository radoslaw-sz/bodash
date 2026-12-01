import type { SandboxCompiled } from "@bodash/core/sandbox"

/**
 * The document of a sandbox frame. The runtime comes from one exact URL
 * (immutable, content-hashed), the block's script is inline and allowed by its
 * hash only — an injected `<script>`, inline or from any other URL (even
 * another file on the Portal), does not run. No `unsafe-eval`, no network
 * (`connect-src 'none'`), no frames, forms, fonts or base URL.
 */

export interface FrameAssets {
  /** Absolute URL of the runtime script, e.g. https://portal.example/sandbox/runtime.<hash>.js */
  runtimeJsUrl: string
  /** Absolute URL of the runtime stylesheet. */
  runtimeCssUrl: string
}

const attr = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;")

function assertUrl(u: string) {
  const url = new URL(u)
  if (url.protocol !== "http:" && url.protocol !== "https:") throw new Error(`runtime URL must be http(s): ${u}`)
  if (url.search || url.hash || /[\s;,']/.test(u)) throw new Error(`runtime URL must be a plain path: ${u}`)
}

/** Content-Security-Policy of a frame (also sent as a header when the frame is served from a separate origin). */
export function frameCsp(assets: FrameAssets, block: Pick<SandboxCompiled, "sha256">): string {
  assertUrl(assets.runtimeJsUrl)
  assertUrl(assets.runtimeCssUrl)
  return [
    "default-src 'none'",
    `script-src ${assets.runtimeJsUrl} 'sha256-${block.sha256}'`,
    `style-src ${assets.runtimeCssUrl} 'unsafe-inline'`,
    "img-src data:",
    "font-src 'none'",
    "connect-src 'none'",
    "frame-src 'none'",
    "child-src 'none'",
    "worker-src 'none'",
    "object-src 'none'",
    "media-src 'none'",
    "manifest-src 'none'",
    "form-action 'none'",
    "base-uri 'none'",
  ].join("; ")
}

/** The HTML of a frame (`srcdoc`, or the body of /sandbox/frame on a separate origin). */
export function buildFrameHtml(assets: FrameAssets, block: SandboxCompiled): string {
  if (/<\/script|<!--/i.test(block.js) || /<\/style/i.test(block.css)) throw new Error("block code contains a closing tag")
  return [
    "<!doctype html>",
    '<html lang="en"><head><meta charset="utf-8">',
    `<meta http-equiv="Content-Security-Policy" content="${attr(frameCsp(assets, block))}">`,
    '<meta name="referrer" content="no-referrer">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<link rel="stylesheet" href="${attr(assets.runtimeCssUrl)}">`,
    `<style>${block.css}</style>`,
    `<script src="${attr(assets.runtimeJsUrl)}"></script>`,
    '</head><body><div id="root"></div>',
    `<script>${block.js}</script>`,
    "</body></html>",
  ].join("")
}

/** Runtime URLs on an origin (the Portal's, or the separate sandbox origin). */
export const runtimeAssets = (origin: string, hash: string): FrameAssets => ({
  runtimeJsUrl: `${origin.replace(/\/$/, "")}/sandbox/runtime.${hash}.js`,
  runtimeCssUrl: `${origin.replace(/\/$/, "")}/sandbox/runtime.${hash}.css`,
})
