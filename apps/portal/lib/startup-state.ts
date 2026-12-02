/** Outcome of the start-up work (lib/startup.ts), read by /api/health. */
export interface StartupState {
  ready: boolean
  errors: string[]
  notes: string[]
}

const g = globalThis as { __bodashStartup?: StartupState }
export const startupState = (): StartupState => (g.__bodashStartup ??= { ready: false, errors: [], notes: [] })
