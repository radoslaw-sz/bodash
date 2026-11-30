import type { NextConfig } from "next"

const nextConfig: NextConfig = {
  transpilePackages: [
    "@bodash/ui",
    "@bodash/core",
    "@bodash/ui-blocks",
    "@bodash/connector-github",
    "@bodash/connector-vercel",
  ],
  // Old onboarding / add-repository links (CLI, plugin, MCP) → Repositories › Add repository.
  async redirects() {
    return [
      { source: "/onboarding", destination: "/repositories/add", permanent: true },
      { source: "/add-repository", destination: "/repositories/add", permanent: true },
    ]
  },
}

export default nextConfig
