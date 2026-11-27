import type { Metadata } from "next"
import { IBM_Plex_Mono, IBM_Plex_Sans } from "next/font/google"

import "@devportal/ui/globals.css"
import { SidebarInset, SidebarProvider } from "@devportal/ui/components/sidebar"
import { TooltipProvider } from "@devportal/ui/components/tooltip"
import { AppSidebar } from "@/components/app-sidebar"
import { FirstRun } from "@/components/first-run"
import { ThemeProvider } from "@/components/theme-provider"
import { store } from "@/lib/gateway"

const fontSans = IBM_Plex_Sans({ subsets: ["latin", "latin-ext"], variable: "--font-sans" })
const fontMono = IBM_Plex_Mono({ subsets: ["latin", "latin-ext"], weight: ["400", "500"], variable: "--font-mono" })

export const dynamic = "force-dynamic"

export const metadata: Metadata = {
  title: "DevPortal",
  description: "AI-configurable developer dashboard",
}

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const scans = await store.listScans()
  return (
    <html lang="en" suppressHydrationWarning className={`${fontSans.variable} ${fontMono.variable} font-sans antialiased`}>
      <body>
        <ThemeProvider>
          <TooltipProvider>
            {scans.length === 0 ? (
              <FirstRun />
            ) : (
              <SidebarProvider className="motion-safe:animate-in motion-safe:fade-in motion-safe:duration-700">
                <AppSidebar />
                <SidebarInset>{children}</SidebarInset>
              </SidebarProvider>
            )}
          </TooltipProvider>
        </ThemeProvider>
      </body>
    </html>
  )
}
