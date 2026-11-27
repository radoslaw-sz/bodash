import type { Metadata } from "next"
import { Geist, Geist_Mono } from "next/font/google"

import "@devportal/ui/globals.css"
import { SidebarInset, SidebarProvider } from "@devportal/ui/components/sidebar"
import { TooltipProvider } from "@devportal/ui/components/tooltip"
import { AppSidebar } from "@/components/app-sidebar"
import { ThemeProvider } from "@/components/theme-provider"

const fontSans = Geist({ subsets: ["latin"], variable: "--font-sans" })
const fontMono = Geist_Mono({ subsets: ["latin"], variable: "--font-mono" })

export const dynamic = "force-dynamic"

export const metadata: Metadata = {
  title: "DevPortal",
  description: "AI-configurable developer dashboard",
}

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" suppressHydrationWarning className={`${fontSans.variable} ${fontMono.variable} font-sans antialiased`}>
      <body>
        <ThemeProvider>
          <TooltipProvider>
            <SidebarProvider>
              <AppSidebar />
              <SidebarInset>{children}</SidebarInset>
            </SidebarProvider>
          </TooltipProvider>
        </ThemeProvider>
      </body>
    </html>
  )
}
