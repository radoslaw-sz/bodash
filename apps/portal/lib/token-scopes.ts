/** What each token scope allows (shown on the Tokens page). `admin` also covers everything else. */
export const SCOPE_HELP = [
  { scope: "read", default: true, help: "Read views, the dashboard, repositories, scans and the catalog" },
  { scope: "views:write", default: true, help: "Create, change and delete views, the dashboard and sandbox blocks" },
  { scope: "data:read", default: true, help: "Preview data from any source (get_resource_data, sandbox queries)" },
  { scope: "scan:write", default: true, help: "Submit scans and scan progress" },
  { scope: "admin", default: false, help: "Everything, including secrets rotate and other tokens" },
] as const
