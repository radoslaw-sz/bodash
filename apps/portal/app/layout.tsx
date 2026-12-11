import type { Metadata } from "next"
import { IBM_Plex_Mono, IBM_Plex_Sans } from "next/font/google"
import { headers } from "next/headers"

import "@bodash/ui/globals.css"
import { SidebarInset, SidebarProvider } from "@bodash/ui/components/sidebar"
import { Toaster } from "@bodash/ui/components/sonner"
import { TooltipProvider } from "@bodash/ui/components/tooltip"
import { AppSidebar } from "@/components/app-sidebar"
import { FirstRun } from "@/components/first-run"
import { FirstRunGate } from "@/components/first-run-gate"
import { ThemeProvider } from "@/components/theme-provider"
import { appearanceClass } from "@/lib/appearance"
import { currentActor } from "@/lib/actor"
import { isDemo } from "@/lib/demo"
import { store } from "@/lib/gateway"

const fontSans = IBM_Plex_Sans({ subsets: ["latin", "latin-ext"], variable: "--font-sans" })
const fontMono = IBM_Plex_Mono({ subsets: ["latin", "latin-ext"], weight: ["400", "500"], variable: "--font-mono" })

export const dynamic = "force-dynamic"

export const metadata: Metadata = {
  title: "BoDash",
  description: "AI-configurable developer dashboard",
}

function Document({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${fontSans.variable} ${fontMono.variable} ${appearanceClass()} font-sans antialiased`}
    >
      <body>
        <ThemeProvider>
          <TooltipProvider>{children}</TooltipProvider>
          <Toaster />
        </ThemeProvider>
      </body>
    </html>
  )
}

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  // Sign-in and invitation pages (proxy.ts): nothing of the app is rendered, so nothing of it is shown to a stranger.
  if ((await headers()).get("x-bodash-bare")) return <Document>{children}</Document>
  const [scans, state, actor] = await Promise.all([store.scans.list(), store.state.get(), currentActor()])
  // First run until a repository is scanned — unless the user skipped it.
  const firstRun = scans.length === 0 && !state.onboardingSkipped
  const shell = (
    <SidebarProvider className="motion-safe:animate-in motion-safe:fade-in motion-safe:duration-700">
      <AppSidebar />
      <SidebarInset>
        {!isDemo() && actor?.role === "viewer" && (
          <p className="border-b bg-muted px-6 py-2 text-sm">You can view. Ask an admin for the editor role to change views.</p>
        )}
        {isDemo() && (
          <p className="border-b bg-signal/10 px-6 py-2 text-sm">
            Public demo · sample data for acme/storefront · read-only
          </p>
        )}
        {children}
      </SidebarInset>
    </SidebarProvider>
  )
  return <Document>{firstRun ? <FirstRunGate onboarding={<FirstRun />}>{shell}</FirstRunGate> : shell}</Document>
}
