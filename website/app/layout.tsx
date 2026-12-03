import type { Metadata } from "next"
import { Analytics } from "@vercel/analytics/next"
import { IBM_Plex_Mono, IBM_Plex_Sans } from "next/font/google"

import { SiteFooter } from "@/components/site-footer"
import { SiteHeader } from "@/components/site-header"

import "./globals.css"

const fontSans = IBM_Plex_Sans({
  subsets: ["latin", "latin-ext"],
  variable: "--font-sans-loaded",
})
const fontMono = IBM_Plex_Mono({
  subsets: ["latin", "latin-ext"],
  weight: ["400", "500"],
  variable: "--font-mono-loaded",
})

export const metadata: Metadata = {
  title: { default: "BoDash", template: "%s · BoDash" },
  description:
    "A self-hosted developer dashboard your coding agent configures. Live views of repos, CI and deployments for the whole team. Read-only, no YAML catalog.",
  openGraph: {
    title: "BoDash",
    description: "A dashboard your agent can configure.",
    images: [{ url: "/screenshots/dashboard.png", width: 2160, height: 1350 }],
  },
}

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={`${fontSans.variable} ${fontMono.variable}`} suppressHydrationWarning>
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: `try{var t=localStorage.getItem("theme");if(t==="dark"||(t!=="light"&&matchMedia("(prefers-color-scheme: dark)").matches))document.documentElement.classList.add("dark")}catch(e){}`,
          }}
        />
      </head>
      <body className="bg-paper text-ink flex min-h-screen flex-col font-sans antialiased">
        <SiteHeader />
        {children}
        <SiteFooter />
        <Analytics />
      </body>
    </html>
  )
}
