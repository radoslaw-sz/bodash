import { IntegrationsCatalog } from "@/components/integrations-catalog"

export const metadata = { title: "Browse integrations" }

export default function BrowseIntegrationsPage() {
  return <IntegrationsCatalog mode="all" />
}
