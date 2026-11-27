import type { NextConfig } from "next"

const nextConfig: NextConfig = {
  transpilePackages: [
    "@devportal/ui",
    "@devportal/core",
    "@devportal/ui-blocks",
    "@devportal/connector-github",
    "@devportal/connector-vercel",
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
