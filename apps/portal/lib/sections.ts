/** Pages of one sidebar entry (e.g. Integrations: yours · connections · all), shown as tabs under the page header. */
export const SECTIONS = {
  integrations: [
    { href: "/integrations", label: "Your integrations" },
    { href: "/connectors", label: "Connections" },
    { href: "/templates/integrations", label: "All integrations" },
  ],
  views: [
    { href: "/views", label: "Suggested" },
    { href: "/templates/views", label: "All views" },
  ],
} as const

export type Section = keyof typeof SECTIONS
