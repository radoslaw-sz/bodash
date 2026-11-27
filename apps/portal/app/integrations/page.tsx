import { IntegrationsCatalog } from "@/components/integrations-catalog"

export const metadata = { title: "Integrations" }

export default function IntegrationsPage() {
  return <IntegrationsCatalog mode="relevant" />
}
