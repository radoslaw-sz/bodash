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
  transpilePackages: [
    "@bodash/ui",
    "@bodash/core",
    "@bodash/ui-blocks",
    "@bodash/sandbox",
    "@bodash/store-postgres",
    "@bodash/connector-github",
    "@bodash/connector-vercel",
  ],
  // The sandbox block compiler runs esbuild's native binary.
  serverExternalPackages: ["esbuild"],
  async headers() {
    return [{ source: "/:path*", headers: [{ key: "Content-Security-Policy", value: frameSrc }] }]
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
