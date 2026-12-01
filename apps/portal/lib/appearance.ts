/**
 * Portal palette.
 * "paper" — the public site: warm paper, ink, burnt orange.
 * "default" — the original Portal theme.
 * Change this one value to switch back.
 */
export const appearance = "paper" as "paper" | "default"

export function appearanceClass() {
  return appearance === "paper" ? "theme-paper" : ""
}
