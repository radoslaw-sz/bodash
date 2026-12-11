import path from "node:path"
import type { NextConfig } from "next"

/**
 * Sandbox frames: the Portal's pages may embed no URL at all (`frame-src 'none'`;
 * srcdoc frames are not URLs), so a sandbox block that navigates its frame is
 * refused by the browser before any request. With BODASH_SANDBOX_ORIGIN set,
 * frames load from that origin's /sandbox/frame/ path only.
 */
const sandboxOrigin = process.env.BODASH_SANDBOX_ORIGIN?.replace(/\/$/, "")
const frameSrc = sandboxOrigin ? `frame-src ${sandboxOrigin}/sandbox/frame/` : "frame-src 'none'"

const nextConfig: NextConfig = {
  // The container image runs `node apps/portal/server.js` from the traced standalone output.
  output: "standalone",
  // The monorepo root, so workspace packages are traced into the standalone output.
  outputFileTracingRoot: path.join(import.meta.dirname, "../.."),
  // The sandbox compiler (esbuild) is loaded at run time with its platform binary; the sandbox runtime assets are read from disk.
  outputFileTracingIncludes: { "/**": ["../../node_modules/.pnpm/@esbuild+*/node_modules/@esbuild/**", "../../packages/sandbox/dist/**"] },
  transpilePackages: [
    "@bodash/ui",
    "@bodash/core",
    "@bodash-app/sdk",
    "@bodash/ui-blocks",
    "@bodash/sandbox",
    "@bodash/store-postgres",
    "@bodash/connector-github",
    "@bodash/connector-vercel",
    "@bodash/connector-sentry",
    "@bodash/connector-gitlab",
    "@bodash/connector-aws",
    "@bodash/connector-supabase",
  ],
  // The sandbox block compiler runs esbuild's native binary.
  serverExternalPackages: ["esbuild"],
  async headers() {
    return [
      { source: "/:path*", headers: [{ key: "Content-Security-Policy", value: frameSrc }] },
      // The sign-in forms are never framed. `same-origin`, never `no-referrer`: with that a browser sends `Origin: null`
      // on the form POST, which the Origin check refuses (an invitation link holds a secret in its path).
      ...["/login", "/invite/:token"].map((source) => ({
        source,
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "same-origin" },
        ],
      })),
      // `bodash login`'s page creates a token on a click: it is never framed (the later rule wins for this path).
      { source: "/cli/:path*", headers: [{ key: "Content-Security-Policy", value: `${frameSrc}; frame-ancestors 'none'` }] },
    ]
  },
  // Old onboarding / add-repository links (CLI, plugin, MCP) → Repositories › Add repository.
  async redirects() {
    return [
      { source: "/onboarding", destination: "/repositories/add", permanent: true },
      { source: "/add-repository", destination: "/repositories/add", permanent: true },
    ]
  },
}

export default nextConfig
