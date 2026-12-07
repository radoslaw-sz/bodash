import { ViewsCatalog } from "@/components/views-catalog"

export const metadata = { title: "All views" }

export default function BrowseViewsPage() {
  return <ViewsCatalog mode="all" />
}
