import type { Metadata } from "next"
import { IBM_Plex_Mono, IBM_Plex_Sans } from "next/font/google"

import "@bodash/ui/globals.css"
import { SidebarInset, SidebarProvider } from "@bodash/ui/components/sidebar"
import { Toaster } from "@bodash/ui/components/sonner"
import { TooltipProvider } from "@bodash/ui/components/tooltip"
import { AppSidebar } from "@/components/app-sidebar"
import { FirstRun } from "@/components/first-run"
import { ThemeProvider } from "@/components/theme-provider"
import { appearanceClass } from "@/lib/appearance"
import { getLicense, licenseNotice } from "@bodash/core/server"
import { isDemo } from "@/lib/demo"
import { store } from "@/lib/gateway"

const fontSans = IBM_Plex_Sans({ subsets: ["latin", "latin-ext"], variable: "--font-sans" })
const fontMono = IBM_Plex_Mono({ subsets: ["latin", "latin-ext"], weight: ["400", "500"], variable: "--font-mono" })

export const dynamic = "force-dynamic"

export const metadata: Metadata = {
  title: "BoDash",
  description: "AI-configurable developer dashboard",
}

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const [scans, state] = await Promise.all([store.scans.list(), store.state.get()])
  // First run until a repository is scanned — unless the user skipped it.
  const firstRun = scans.length === 0 && !state.onboardingSkipped
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${fontSans.variable} ${fontMono.variable} ${appearanceClass()} font-sans antialiased`}
    >
      <body>
        <ThemeProvider>
          <TooltipProvider>
            {firstRun ? (
              <FirstRun />
            ) : (
              <SidebarProvider className="motion-safe:animate-in motion-safe:fade-in motion-safe:duration-700">
                <AppSidebar />
                <SidebarInset>
                  {isDemo() && (
                    <p className="border-b bg-signal/10 px-6 py-2 text-sm">
                      Public demo · sample data for acme/storefront · read-only
                    </p>
                  )}
                  {(() => {
                    const notice = licenseNotice(getLicense())
                    return notice ? <p role="status" className="border-b bg-destructive/10 px-6 py-2 text-sm">{notice}</p> : null
                  })()}
                  {children}
                </SidebarInset>
              </SidebarProvider>
            )}
          </TooltipProvider>
          <Toaster />
        </ThemeProvider>
      </body>
    </html>
  )
}
