"use client"

import { usePathname } from "next/navigation"

/** People and access are set up before (and regardless of) the first scan: these pages are never behind the first-run screen. */
const ALWAYS = /^\/(account|users|settings|tokens)(\/|$)/

export function FirstRunGate({ onboarding, children }: { onboarding: React.ReactNode; children: React.ReactNode }) {
  return ALWAYS.test(usePathname()) ? children : onboarding
}
