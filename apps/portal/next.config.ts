import type { NextConfig } from "next"

const nextConfig: NextConfig = {
  transpilePackages: [
    "@devportal/ui",
    "@devportal/core",
    "@devportal/ui-blocks",
    "@devportal/connector-github",
    "@devportal/connector-vercel",
  ],
}

export default nextConfig
