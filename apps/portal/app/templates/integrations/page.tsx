import { IntegrationsCatalog } from "@/components/integrations-catalog"

export const metadata = { title: "All integrations" }

export default function BrowseIntegrationsPage() {
  return <IntegrationsCatalog mode="all" />
}
